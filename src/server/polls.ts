import type { Db } from "./db.ts";
import type { PollKind } from "../generated/prisma/client.ts";
import { DomainError } from "./errors.ts";

/** choiceKey for single-choice polls; see the Vote model in schema.prisma. */
export const SINGLE_CHOICE_KEY = "single";

export interface OptionInput {
  label: string;
  url?: string | null;
  startDate?: Date | null;
  endDate?: Date | null;
}

async function requireMember(db: Db, tripId: string, memberId: string) {
  const member = await db.member.findUnique({ where: { id: memberId } });
  if (!member || member.tripId !== tripId) {
    throw new DomainError("FORBIDDEN", "You are not a member of this trip.");
  }
  return member;
}

async function requirePoll(db: Db, pollId: string) {
  const poll = await db.poll.findUnique({ where: { id: pollId } });
  if (!poll) throw new DomainError("NOT_FOUND", "Poll not found.");
  return poll;
}

export async function createPoll(
  db: Db,
  input: {
    tripId: string;
    memberId: string;
    question: string;
    kind?: PollKind;
    multiChoice?: boolean;
    options: OptionInput[];
  },
) {
  await requireMember(db, input.tripId, input.memberId);
  if (input.options.length < 2) {
    throw new DomainError("INVALID", "A poll needs at least two options.");
  }
  return db.poll.create({
    data: {
      tripId: input.tripId,
      createdById: input.memberId,
      question: input.question,
      kind: input.kind ?? "OTHER",
      multiChoice: input.multiChoice ?? false,
      options: {
        create: input.options.map((o) => ({ ...o, createdById: input.memberId })),
      },
    },
    include: { options: true },
  });
}

/** Anyone on the trip can suggest another option while the poll is open. */
export async function addOption(db: Db, input: { pollId: string; memberId: string } & OptionInput) {
  const { pollId, memberId, ...option } = input;
  const poll = await requirePoll(db, pollId);
  await requireMember(db, poll.tripId, memberId);
  if (poll.status === "CLOSED") throw new DomainError("POLL_CLOSED", "This poll is closed.");
  return db.pollOption.create({ data: { ...option, pollId, createdById: memberId } });
}

/**
 * Sets whether `memberId` votes for `optionId`. The caller sends the state it
 * wants (selected or not) rather than "toggle", so retries and double clicks
 * are idempotent. For single-choice polls, selecting an option replaces the
 * member's previous choice in one atomic upsert.
 */
export async function setVote(
  db: Db,
  input: { pollId: string; optionId: string; memberId: string; selected: boolean },
) {
  const poll = await db.poll.findUnique({
    where: { id: input.pollId },
    include: { options: { where: { id: input.optionId }, select: { id: true } } },
  });
  if (!poll || poll.options.length === 0) throw new DomainError("NOT_FOUND", "Option not found.");
  await requireMember(db, poll.tripId, input.memberId);
  if (poll.status === "CLOSED") throw new DomainError("POLL_CLOSED", "This poll is closed.");

  const { pollId, optionId, memberId } = input;
  if (!input.selected) {
    await db.vote.deleteMany({ where: { pollId, optionId, memberId } });
    return;
  }
  const choiceKey = poll.multiChoice ? optionId : SINGLE_CHOICE_KEY;
  await db.vote.upsert({
    where: { pollId_memberId_choiceKey: { pollId, memberId, choiceKey } },
    update: { optionId },
    create: { pollId, optionId, memberId, choiceKey },
  });
}

/** Closes voting. Allowed for the organiser or whoever created the poll. */
export async function closePoll(db: Db, input: { pollId: string; memberId: string }) {
  const poll = await requirePoll(db, input.pollId);
  const member = await requireMember(db, poll.tripId, input.memberId);
  if (member.role !== "ORGANISER" && poll.createdById !== member.id) {
    throw new DomainError("FORBIDDEN", "Only the organiser or the poll's creator can close it.");
  }
  return db.poll.update({
    where: { id: poll.id },
    data: { status: "CLOSED", closedAt: new Date() },
  });
}

export interface PollResult {
  id: string;
  question: string;
  kind: PollKind;
  multiChoice: boolean;
  closed: boolean;
  createdById: string;
  options: {
    id: string;
    label: string;
    url: string | null;
    startDate: string | null;
    endDate: string | null;
    voterIds: string[];
  }[];
  /** Option ids with the most votes (several on a tie, empty with no votes). */
  leaders: string[];
}

export async function listPolls(db: Db, tripId: string): Promise<PollResult[]> {
  const polls = await db.poll.findMany({
    where: { tripId },
    orderBy: { createdAt: "desc" },
    include: {
      options: { orderBy: { createdAt: "asc" }, include: { votes: { select: { memberId: true } } } },
    },
  });
  return polls.map((p) => {
    const options = p.options.map((o) => ({
      id: o.id,
      label: o.label,
      url: o.url,
      startDate: o.startDate?.toISOString().slice(0, 10) ?? null,
      endDate: o.endDate?.toISOString().slice(0, 10) ?? null,
      voterIds: o.votes.map((v) => v.memberId),
    }));
    const max = Math.max(0, ...options.map((o) => o.voterIds.length));
    return {
      id: p.id,
      question: p.question,
      kind: p.kind,
      multiChoice: p.multiChoice,
      closed: p.status === "CLOSED",
      createdById: p.createdById,
      options,
      leaders: max === 0 ? [] : options.filter((o) => o.voterIds.length === max).map((o) => o.id),
    };
  });
}
