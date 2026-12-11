"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/server/db";
import { DomainError } from "@/server/errors";
import { currentMember } from "@/server/identity";
import { addOption, closePoll, createPoll, setVote } from "@/server/polls";
import { rotateInviteCode } from "@/server/trips";

export type ActionResult = { ok: true } | { ok: false; error: string };

async function run(tripId: string, fn: (memberId: string) => Promise<unknown>): Promise<ActionResult> {
  const member = await currentMember(tripId);
  if (!member) return { ok: false, error: "You are not a member of this trip." };
  try {
    await fn(member.id);
  } catch (e) {
    if (e instanceof DomainError) return { ok: false, error: e.message };
    throw e;
  }
  revalidatePath(`/t/${tripId}`);
  return { ok: true };
}

const optionSchema = z.object({
  label: z.string().trim().min(1).max(120),
  url: z.url().max(500).optional().or(z.literal("").transform(() => undefined)),
  startDate: z.iso.date().optional(),
  endDate: z.iso.date().optional(),
});

const createPollSchema = z.object({
  question: z.string().trim().min(1).max(200),
  kind: z.enum(["DATES", "PLACE", "STAY", "OTHER"]),
  multiChoice: z.boolean(),
  options: z.array(optionSchema).min(2).max(12),
});

function toOption(o: z.infer<typeof optionSchema>) {
  return {
    label: o.label,
    url: o.url ?? null,
    startDate: o.startDate ? new Date(o.startDate) : null,
    endDate: o.endDate ? new Date(o.endDate) : null,
  };
}

export async function createPollAction(tripId: string, input: z.input<typeof createPollSchema>) {
  const parsed = createPollSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "A poll needs a question and two options." } as const;
  return run(tripId, (memberId) =>
    createPoll(getDb(), { tripId, memberId, ...parsed.data, options: parsed.data.options.map(toOption) }),
  );
}

export async function addOptionAction(tripId: string, pollId: string, input: z.input<typeof optionSchema>) {
  const parsed = optionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "The option needs a name." } as const;
  return run(tripId, (memberId) => addOption(getDb(), { pollId, memberId, ...toOption(parsed.data) }));
}

export async function setVoteAction(tripId: string, pollId: string, optionId: string, selected: boolean) {
  return run(tripId, (memberId) => setVote(getDb(), { pollId, optionId, memberId, selected }));
}

export async function closePollAction(tripId: string, pollId: string) {
  return run(tripId, (memberId) => closePoll(getDb(), { pollId, memberId }));
}

export async function rotateInviteAction(tripId: string) {
  return run(tripId, (memberId) => rotateInviteCode(getDb(), { tripId, memberId }));
}
