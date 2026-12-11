"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/server/db";
import { DomainError } from "@/server/errors";
import { ensureDeviceKeyHash } from "@/server/identity";
import { createTrip, joinTrip } from "@/server/trips";

export type FormState = { error?: string } | undefined;

const name = z.string().trim().min(1, "Required").max(60);

const createTripSchema = z.object({
  tripName: name,
  destination: z.string().trim().max(80).optional(),
  yourName: name,
});

export async function createTripAction(_: FormState, form: FormData): Promise<FormState> {
  const parsed = createTripSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Give the trip and yourself a name." };
  const trip = await createTrip(getDb(), {
    name: parsed.data.tripName,
    destination: parsed.data.destination,
    organiserName: parsed.data.yourName,
    deviceKeyHash: await ensureDeviceKeyHash(),
  });
  redirect(`/t/${trip.id}`);
}

const joinSchema = z.object({ inviteCode: z.string().min(1), yourName: name });

export async function joinTripAction(_: FormState, form: FormData): Promise<FormState> {
  const parsed = joinSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Tell everyone your name." };
  let tripId: string;
  try {
    const member = await joinTrip(getDb(), {
      inviteCode: parsed.data.inviteCode,
      displayName: parsed.data.yourName,
      deviceKeyHash: await ensureDeviceKeyHash(),
    });
    tripId = member.tripId;
  } catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    throw e;
  }
  redirect(`/t/${tripId}`);
}
