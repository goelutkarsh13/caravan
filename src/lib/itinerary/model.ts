/**
 * The shared itinerary as a Yjs document.
 *
 * Shape:
 *   doc.getMap("days")  : dayId  -> Y.Map { label: string, date: string, order: string }
 *   doc.getMap("items") : itemId -> Y.Map { dayId, order, time, place, link, createdBy: string,
 *                                           title: Y.Text, notes: Y.Text }
 *
 * Why this shape (conflict behaviour, all of which is covered by model.test.ts):
 *
 * - Items live in one flat map keyed by id, not in per-day arrays. Moving an
 *   item is "set dayId and order" on that item, which is a last-writer-wins
 *   register. With Y.Array, a move is delete + insert, and two people moving
 *   the same item concurrently would end up with two copies of it.
 * - Ordering uses fractional index strings ("a0", "a0V", ...). Inserting
 *   between two items writes one key and touches nobody else's data.
 *   Two concurrent inserts at the same spot can get the same key; ties are
 *   broken by id so every replica shows the same order.
 * - title and notes are Y.Text, so two people typing in the same field merge
 *   character by character instead of one overwriting the other.
 * - time, place, link are plain values: concurrent edits to the same field
 *   resolve last-writer-wins (deterministically, by Yjs client id). Edits to
 *   different fields of the same item never conflict.
 * - Deleting a day deletes the items it holds at that moment. An item that
 *   someone else added to that day concurrently is not lost: its dayId points
 *   at a day that no longer exists, so it shows up under "Unscheduled".
 * - Deleting an item wins over concurrent edits to it.
 */
import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import * as Y from "yjs";

export type ItemField = "time" | "place" | "link";
export type ItemTextField = "title" | "notes";

export interface DayView {
  id: string;
  label: string;
  date: string;
  order: string;
}

export interface ItemView {
  id: string;
  dayId: string;
  order: string;
  title: string;
  notes: string;
  time: string;
  place: string;
  link: string;
  createdBy: string;
}

export interface ItinerarySnapshot {
  days: DayView[];
  itemsByDay: Record<string, ItemView[]>;
  /** Items whose day was deleted concurrently with them being added or moved. */
  unscheduled: ItemView[];
}

type YDay = Y.Map<string>;
type YItem = Y.Map<string | Y.Text>;

export function roots(doc: Y.Doc) {
  return {
    days: doc.getMap<YDay>("days"),
    items: doc.getMap<YItem>("items"),
  };
}

export function newId(): string {
  return crypto.randomUUID();
}

function byOrderThenId(a: { order: string; id: string }, b: { order: string; id: string }) {
  if (a.order < b.order) return -1;
  if (a.order > b.order) return 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** A fractional key that sorts after every key in an already sorted list. */
function keyAtEnd(sortedOrders: string[]): string {
  return generateKeyBetween(sortedOrders.at(-1) ?? null, null);
}

/**
 * Returns an order key that places a new entry at `index` among `siblings`
 * (sorted by order then id).
 *
 * Concurrent inserts at the same spot can leave two siblings with the same
 * key. No key sorts strictly between equal keys, so when the insertion point
 * falls inside such a tie, the tied siblings after the insertion point are
 * re-keyed (in the same transaction) to make room.
 */
function insertionKey(siblings: { order: string; map: Y.Map<unknown> }[], index: number): string {
  const lower = index > 0 ? siblings[index - 1].order : null;
  let j = index;
  while (lower !== null && j < siblings.length && siblings[j].order <= lower) j++;
  const upper = siblings[j]?.order ?? null;
  const tied = siblings.slice(index, j);
  const keys = generateNKeysBetween(lower, upper, tied.length + 1);
  tied.forEach((s, k) => s.map.set("order", keys[k + 1]));
  return keys[0];
}

function readDay(id: string, m: YDay): DayView {
  return {
    id,
    label: m.get("label") ?? "",
    date: m.get("date") ?? "",
    order: m.get("order") ?? "",
  };
}

function readItem(id: string, m: YItem): ItemView {
  const str = (k: string) => {
    const v = m.get(k);
    return typeof v === "string" ? v : v instanceof Y.Text ? v.toString() : "";
  };
  return {
    id,
    dayId: str("dayId"),
    order: str("order"),
    title: str("title"),
    notes: str("notes"),
    time: str("time"),
    place: str("place"),
    link: str("link"),
    createdBy: str("createdBy"),
  };
}

export function snapshot(doc: Y.Doc): ItinerarySnapshot {
  const { days, items } = roots(doc);
  const dayList = [...days.entries()].map(([id, m]) => readDay(id, m)).sort(byOrderThenId);
  const itemsByDay: Record<string, ItemView[]> = Object.fromEntries(dayList.map((d) => [d.id, []]));
  const unscheduled: ItemView[] = [];
  for (const [id, m] of items.entries()) {
    const item = readItem(id, m);
    (itemsByDay[item.dayId] ?? unscheduled).push(item);
  }
  for (const list of Object.values(itemsByDay)) list.sort(byOrderThenId);
  unscheduled.sort(byOrderThenId);
  return { days: dayList, itemsByDay, unscheduled };
}

function itemSiblings(doc: Y.Doc, dayId: string, excludeId?: string) {
  const items = roots(doc).items;
  return (snapshot(doc).itemsByDay[dayId] ?? [])
    .filter((i) => i.id !== excludeId)
    .map((i) => ({ order: i.order, map: items.get(i.id)! as Y.Map<unknown> }));
}

export function addDay(doc: Y.Doc, init: { label: string; date?: string; id?: string }): string {
  const id = init.id ?? newId();
  doc.transact(() => {
    const orders = snapshot(doc).days.map((d) => d.order);
    const m = new Y.Map<string>();
    m.set("label", init.label);
    m.set("date", init.date ?? "");
    m.set("order", keyAtEnd(orders));
    roots(doc).days.set(id, m);
  });
  return id;
}

export function setDayField(doc: Y.Doc, dayId: string, field: "label" | "date", value: string) {
  roots(doc).days.get(dayId)?.set(field, value);
}

/** Deletes the day and the items currently on it. See module docs for concurrency. */
export function removeDay(doc: Y.Doc, dayId: string) {
  doc.transact(() => {
    const { days, items } = roots(doc);
    for (const [id, m] of [...items.entries()]) {
      if (m.get("dayId") === dayId) items.delete(id);
    }
    days.delete(dayId);
  });
}

/**
 * Adds an item to a day. `index` is the position among that day's items
 * (defaults to the end).
 */
export function addItem(
  doc: Y.Doc,
  dayId: string,
  init: { title: string; createdBy: string; index?: number; id?: string },
): string {
  const id = init.id ?? newId();
  doc.transact(() => {
    const siblings = itemSiblings(doc, dayId);
    const index = Math.max(0, Math.min(init.index ?? siblings.length, siblings.length));
    const m: YItem = new Y.Map();
    m.set("dayId", dayId);
    m.set("order", insertionKey(siblings, index));
    m.set("time", "");
    m.set("place", "");
    m.set("link", "");
    m.set("createdBy", init.createdBy);
    m.set("title", new Y.Text(init.title));
    m.set("notes", new Y.Text());
    roots(doc).items.set(id, m);
  });
  return id;
}

export function setItemField(doc: Y.Doc, itemId: string, field: ItemField, value: string) {
  roots(doc).items.get(itemId)?.set(field, value);
}

/**
 * Applies a whole-string edit (e.g. from a textarea) to a Y.Text as a minimal
 * splice, so concurrent typing elsewhere in the same field is preserved.
 */
export function applyTextDiff(text: Y.Text, next: string) {
  const prev = text.toString();
  if (prev === next) return;
  let start = 0;
  const maxStart = Math.min(prev.length, next.length);
  while (start < maxStart && prev[start] === next[start]) start++;
  let endPrev = prev.length;
  let endNext = next.length;
  while (endPrev > start && endNext > start && prev[endPrev - 1] === next[endNext - 1]) {
    endPrev--;
    endNext--;
  }
  const splice = () => {
    if (endPrev > start) text.delete(start, endPrev - start);
    if (endNext > start) text.insert(start, next.slice(start, endNext));
  };
  if (text.doc) text.doc.transact(splice);
  else splice();
}

export function getItemText(doc: Y.Doc, itemId: string, field: ItemTextField): Y.Text | null {
  const v = roots(doc).items.get(itemId)?.get(field);
  return v instanceof Y.Text ? v : null;
}

export function editItemText(doc: Y.Doc, itemId: string, field: ItemTextField, next: string) {
  const text = getItemText(doc, itemId, field);
  if (text) applyTextDiff(text, next);
}

/** Moves an item to `index` within `toDayId` (index counted without the item itself). */
export function moveItem(doc: Y.Doc, itemId: string, toDayId: string, index: number) {
  doc.transact(() => {
    const m = roots(doc).items.get(itemId);
    if (!m) return;
    const siblings = itemSiblings(doc, toDayId, itemId);
    const order = insertionKey(siblings, Math.max(0, Math.min(index, siblings.length)));
    m.set("dayId", toDayId);
    m.set("order", order);
  });
}

export function removeItem(doc: Y.Doc, itemId: string) {
  roots(doc).items.delete(itemId);
}
