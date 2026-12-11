import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { addOption, closePoll, createPoll, listPolls, setVote } from "./polls.ts";
import { testDb } from "./test-db.ts";
import { createTrip, joinTrip, rotateInviteCode } from "./trips.ts";

const { db, reset } = testDb();
afterAll(() => db.$disconnect());

async function tripWithTwoMembers() {
  const trip = await createTrip(db, {
    name: "Lisbon",
    organiserName: "Ana",
    deviceKeyHash: "ana-device",
  });
  const ana = trip.members[0];
  const ben = await joinTrip(db, {
    inviteCode: trip.inviteCode,
    displayName: "Ben",
    deviceKeyHash: "ben-device",
  });
  return { trip, ana, ben };
}

beforeEach(reset);

describe("trips and invites", () => {
  it("makes the creator the organiser and lets others join by code", async () => {
    const { trip, ana, ben } = await tripWithTwoMembers();
    expect(ana.role).toBe("ORGANISER");
    expect(ben.role).toBe("PARTICIPANT");
    expect(ben.tripId).toBe(trip.id);
  });

  it("does not create a second member when the same browser opens the link twice", async () => {
    const { trip, ben } = await tripWithTwoMembers();
    const again = await joinTrip(db, {
      inviteCode: trip.inviteCode,
      displayName: "Benjamin",
      deviceKeyHash: "ben-device",
    });
    expect(again.id).toBe(ben.id);
    expect(await db.member.count({ where: { tripId: trip.id } })).toBe(2);
  });

  it("invalidates the old link when the organiser resets it", async () => {
    const { trip, ana, ben } = await tripWithTwoMembers();
    await expect(rotateInviteCode(db, { tripId: trip.id, memberId: ben.id })).rejects.toThrow(
      /organiser/,
    );
    const updated = await rotateInviteCode(db, { tripId: trip.id, memberId: ana.id });
    expect(updated.inviteCode).not.toBe(trip.inviteCode);
    await expect(
      joinTrip(db, { inviteCode: trip.inviteCode, displayName: "Cy", deviceKeyHash: "cy" }),
    ).rejects.toThrow(/no longer valid/);
  });
});

describe("polls and votes", () => {
  async function singleChoicePoll() {
    const ctx = await tripWithTwoMembers();
    const poll = await createPoll(db, {
      tripId: ctx.trip.id,
      memberId: ctx.ana.id,
      question: "Which weekend?",
      kind: "DATES",
      options: [{ label: "May 3-5" }, { label: "May 10-12" }, { label: "May 17-19" }],
    });
    return { ...ctx, poll, opts: poll.options.map((o) => o.id) };
  }

  it("replaces the previous choice in a single-choice poll", async () => {
    const { trip, ben, poll, opts } = await singleChoicePoll();
    await setVote(db, { pollId: poll.id, optionId: opts[0], memberId: ben.id, selected: true });
    await setVote(db, { pollId: poll.id, optionId: opts[1], memberId: ben.id, selected: true });
    const [result] = await listPolls(db, trip.id);
    expect(result.options.map((o) => o.voterIds.length)).toEqual([0, 1, 0]);
    expect(result.leaders).toEqual([opts[1]]);
  });

  it("never records two votes for one member when votes race", async () => {
    const { ben, poll, opts } = await singleChoicePoll();
    await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        setVote(db, {
          pollId: poll.id,
          optionId: opts[i % 3],
          memberId: ben.id,
          selected: true,
        }),
      ),
    );
    expect(await db.vote.count({ where: { pollId: poll.id, memberId: ben.id } })).toBe(1);
  });

  it("allows one vote per option in a multi-choice poll, idempotently", async () => {
    const { trip, ana, ben } = await tripWithTwoMembers();
    const poll = await createPoll(db, {
      tripId: trip.id,
      memberId: ana.id,
      question: "Day trips",
      multiChoice: true,
      options: [{ label: "Sintra" }, { label: "Cascais" }],
    });
    const [sintra, cascais] = poll.options.map((o) => o.id);
    await Promise.all([
      setVote(db, { pollId: poll.id, optionId: sintra, memberId: ben.id, selected: true }),
      setVote(db, { pollId: poll.id, optionId: sintra, memberId: ben.id, selected: true }),
      setVote(db, { pollId: poll.id, optionId: cascais, memberId: ben.id, selected: true }),
    ]);
    await setVote(db, { pollId: poll.id, optionId: cascais, memberId: ana.id, selected: true });
    await setVote(db, { pollId: poll.id, optionId: sintra, memberId: ben.id, selected: false });
    const [result] = await listPolls(db, trip.id);
    expect(result.options[0].voterIds).toEqual([]);
    expect([...result.options[1].voterIds].sort()).toEqual([ana.id, ben.id].sort());
    expect(result.leaders).toEqual([cascais]);
  });

  it("rejects votes and new options once closed, and only lets the right people close", async () => {
    const { ben, ana, poll, opts } = await singleChoicePoll();
    await expect(closePoll(db, { pollId: poll.id, memberId: ben.id })).rejects.toThrow(
      /organiser/,
    );
    await closePoll(db, { pollId: poll.id, memberId: ana.id });
    await expect(
      setVote(db, { pollId: poll.id, optionId: opts[0], memberId: ben.id, selected: true }),
    ).rejects.toThrow(/closed/);
    await expect(addOption(db, { pollId: poll.id, memberId: ben.id, label: "June" })).rejects.toThrow(
      /closed/,
    );
  });

  it("rejects votes from people outside the trip", async () => {
    const { poll, opts } = await singleChoicePoll();
    const other = await createTrip(db, { name: "Other", organiserName: "Zed", deviceKeyHash: "z" });
    await expect(
      setVote(db, {
        pollId: poll.id,
        optionId: opts[0],
        memberId: other.members[0].id,
        selected: true,
      }),
    ).rejects.toThrow(/not a member/);
  });
});
