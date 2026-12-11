import type { Db } from "./db.ts";
import { DomainError } from "./errors.ts";
import { newInviteCode } from "./keys.ts";

export async function createTrip(
  db: Db,
  input: { name: string; destination?: string; organiserName: string; deviceKeyHash: string },
) {
  return db.trip.create({
    data: {
      name: input.name,
      destination: input.destination || null,
      inviteCode: newInviteCode(),
      members: {
        create: {
          displayName: input.organiserName,
          role: "ORGANISER",
          deviceKeyHash: input.deviceKeyHash,
        },
      },
    },
    include: { members: true },
  });
}

export function findTripByInvite(db: Db, inviteCode: string) {
  return db.trip.findUnique({
    where: { inviteCode },
    select: { id: true, name: true, destination: true, _count: { select: { members: true } } },
  });
}

/**
 * Joins the trip behind an invite code. Idempotent per browser: opening the
 * link again returns the existing membership instead of creating a duplicate.
 */
export async function joinTrip(
  db: Db,
  input: { inviteCode: string; displayName: string; deviceKeyHash: string },
) {
  const trip = await db.trip.findUnique({ where: { inviteCode: input.inviteCode } });
  if (!trip) throw new DomainError("NOT_FOUND", "This invite link is no longer valid.");
  return db.member.upsert({
    where: { tripId_deviceKeyHash: { tripId: trip.id, deviceKeyHash: input.deviceKeyHash } },
    update: {},
    create: { tripId: trip.id, displayName: input.displayName, deviceKeyHash: input.deviceKeyHash },
  });
}

export function findMember(db: Db, tripId: string, deviceKeyHash: string) {
  return db.member.findUnique({
    where: { tripId_deviceKeyHash: { tripId, deviceKeyHash } },
  });
}

/** Replaces the invite code so the old link stops working. Organiser only. */
export async function rotateInviteCode(db: Db, input: { tripId: string; memberId: string }) {
  const member = await db.member.findUnique({ where: { id: input.memberId } });
  if (!member || member.tripId !== input.tripId || member.role !== "ORGANISER") {
    throw new DomainError("FORBIDDEN", "Only the organiser can reset the invite link.");
  }
  return db.trip.update({ where: { id: input.tripId }, data: { inviteCode: newInviteCode() } });
}

export function getTripForMember(db: Db, tripId: string) {
  return db.trip.findUnique({
    where: { id: tripId },
    include: { members: { orderBy: { joinedAt: "asc" } } },
  });
}
