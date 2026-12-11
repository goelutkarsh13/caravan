/**
 * Conflict scenarios for the itinerary CRDT.
 *
 * Each test creates replicas that start from the same state, makes edits on
 * them while "offline" (no exchange), then syncs and checks that every replica
 * converges to the same, sensible result.
 */
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  addDay,
  addItem,
  editItemText,
  moveItem,
  removeDay,
  removeItem,
  setItemField,
  snapshot,
} from "./model";

function replica(clientID: number, from?: Y.Doc): Y.Doc {
  const doc = new Y.Doc();
  doc.clientID = clientID;
  if (from) Y.applyUpdate(doc, Y.encodeStateAsUpdate(from));
  return doc;
}

/** Full mesh exchange of missing updates, as reconnecting clients would do. */
function syncAll(...docs: Y.Doc[]) {
  for (const a of docs) {
    for (const b of docs) {
      if (a !== b) Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
    }
  }
}

function expectConverged(...docs: Y.Doc[]) {
  const first = JSON.stringify(snapshot(docs[0]));
  for (const d of docs.slice(1)) expect(JSON.stringify(snapshot(d))).toBe(first);
}

function titles(doc: Y.Doc, dayId: string) {
  return snapshot(doc).itemsByDay[dayId].map((i) => i.title);
}

function setup() {
  const base = replica(1);
  const day1 = addDay(base, { label: "Day 1", id: "day1" });
  const day2 = addDay(base, { label: "Day 2", id: "day2" });
  const museum = addItem(base, day1, { title: "Museum", createdBy: "m1", id: "museum" });
  const lunch = addItem(base, day1, { title: "Lunch", createdBy: "m1", id: "lunch" });
  const alice = replica(2, base);
  const bob = replica(3, base);
  return { base, alice, bob, day1, day2, museum, lunch };
}

describe("itinerary model", () => {
  it("keeps days and items in insertion order", () => {
    const { base, day1 } = setup();
    expect(snapshot(base).days.map((d) => d.label)).toEqual(["Day 1", "Day 2"]);
    expect(titles(base, day1)).toEqual(["Museum", "Lunch"]);
    addItem(base, day1, { title: "Coffee", createdBy: "m1", index: 0 });
    addItem(base, day1, { title: "Walk", createdBy: "m1", index: 2 });
    expect(titles(base, day1)).toEqual(["Coffee", "Museum", "Walk", "Lunch"]);
  });

  it("merges concurrent edits to different fields of the same item", () => {
    const { alice, bob, museum } = setup();
    setItemField(alice, museum, "time", "10:00");
    setItemField(bob, museum, "place", "Louvre");
    syncAll(alice, bob);
    const item = snapshot(alice).itemsByDay.day1[0];
    expect(item).toMatchObject({ time: "10:00", place: "Louvre" });
    expectConverged(alice, bob);
  });

  it("resolves concurrent edits to the same plain field to one value on every replica", () => {
    const { alice, bob, museum } = setup();
    setItemField(alice, museum, "time", "10:00");
    setItemField(bob, museum, "time", "11:30");
    syncAll(alice, bob);
    expect(["10:00", "11:30"]).toContain(snapshot(alice).itemsByDay.day1[0].time);
    expectConverged(alice, bob);
  });

  it("merges concurrent typing in the same notes field character by character", () => {
    const { base, museum } = setup();
    editItemText(base, museum, "notes", "Buy tickets");
    const alice = replica(2, base);
    const bob = replica(3, base);
    editItemText(alice, museum, "notes", "Buy tickets online");
    editItemText(bob, museum, "notes", "Buy 4 tickets");
    syncAll(alice, bob);
    expect(snapshot(alice).itemsByDay.day1[0].notes).toBe("Buy 4 tickets online");
    expectConverged(alice, bob);
  });

  it("does not duplicate an item that two people move at the same time", () => {
    const { alice, bob, day1, day2, museum } = setup();
    moveItem(alice, museum, day2, 0);
    moveItem(bob, museum, day1, 1); // Bob moves it below lunch instead
    syncAll(alice, bob);
    const snap = snapshot(alice);
    const all = [...snap.itemsByDay.day1, ...snap.itemsByDay.day2].filter((i) => i.id === museum);
    expect(all).toHaveLength(1);
    expectConverged(alice, bob);
  });

  it("keeps both items when two people insert at the same position", () => {
    const { alice, bob, day1 } = setup();
    addItem(alice, day1, { title: "Alice's cafe", createdBy: "a", index: 1 });
    addItem(bob, day1, { title: "Bob's bakery", createdBy: "b", index: 1 });
    syncAll(alice, bob);
    const t = titles(alice, day1);
    expect(t).toHaveLength(4);
    expect(t[0]).toBe("Museum");
    expect(t[3]).toBe("Lunch");
    expect(new Set(t.slice(1, 3))).toEqual(new Set(["Alice's cafe", "Bob's bakery"]));
    expectConverged(alice, bob);

    // Inserting between the two tied keys still works.
    addItem(alice, day1, { title: "Between", createdBy: "a", index: 2 });
    expect(titles(alice, day1)[2]).toBe("Between");
  });

  it("keeps an item added to a day that someone else deleted, as unscheduled", () => {
    const { alice, bob, day1, museum } = setup();
    removeDay(alice, day1);
    const late = addItem(bob, day1, { title: "Late addition", createdBy: "b" });
    syncAll(alice, bob);
    const snap = snapshot(alice);
    expect(snap.days.map((d) => d.id)).toEqual(["day2"]);
    expect(snap.unscheduled.map((i) => i.id)).toEqual([late]);
    // Items that were on the day when it was deleted are gone.
    expect(snap.unscheduled.find((i) => i.id === museum)).toBeUndefined();
    expectConverged(alice, bob);
  });

  it("lets a delete win over a concurrent edit", () => {
    const { alice, bob, day1, lunch } = setup();
    removeItem(alice, lunch);
    editItemText(bob, lunch, "title", "Long lunch");
    syncAll(alice, bob);
    expect(titles(alice, day1)).toEqual(["Museum"]);
    expectConverged(alice, bob);
  });

  it("converges for three replicas after a long random offline session", () => {
    const { base, day1, day2 } = setup();
    const docs = [replica(10, base), replica(11, base), replica(12, base)];
    let seed = 42;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];

    for (let round = 0; round < 20; round++) {
      for (const doc of docs) {
        for (let op = 0; op < 5; op++) {
          const snap = snapshot(doc);
          const items = [...Object.values(snap.itemsByDay).flat(), ...snap.unscheduled];
          const r = rand();
          if (r < 0.3 || items.length === 0) {
            addItem(doc, pick([day1, day2]), {
              title: `t${round}`,
              createdBy: String(doc.clientID),
              index: Math.floor(rand() * 4),
            });
          } else if (r < 0.5) {
            moveItem(doc, pick(items).id, pick([day1, day2]), Math.floor(rand() * 4));
          } else if (r < 0.7) {
            editItemText(doc, pick(items).id, "notes", `n${Math.floor(rand() * 100)}`);
          } else if (r < 0.85) {
            setItemField(doc, pick(items).id, "time", `${Math.floor(rand() * 24)}:00`);
          } else {
            removeItem(doc, pick(items).id);
          }
        }
      }
      // Sync only some rounds, so replicas drift apart for a while.
      if (round % 4 === 3) syncAll(...docs);
    }
    syncAll(...docs);
    expectConverged(...docs);
  });
});
