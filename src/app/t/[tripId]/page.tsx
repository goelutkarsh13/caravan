import { notFound } from "next/navigation";
import { TripRoom } from "@/components/TripRoom";
import { getDb } from "@/server/db";
import { currentMember } from "@/server/identity";
import { listPolls } from "@/server/polls";
import { getTripForMember } from "@/server/trips";

export const dynamic = "force-dynamic";

export default async function TripPage({ params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  const me = await currentMember(tripId);
  if (!me) {
    return (
      <div className="card mx-auto max-w-md text-center">
        <h1 className="text-lg font-semibold">You're not on this trip yet</h1>
        <p className="text-sm text-stone-600">Ask the organiser for the invite link.</p>
      </div>
    );
  }
  const db = getDb();
  const [trip, polls] = await Promise.all([getTripForMember(db, tripId), listPolls(db, tripId)]);
  if (!trip) notFound();

  return (
    <TripRoom
      trip={{ id: trip.id, name: trip.name, destination: trip.destination, inviteCode: trip.inviteCode }}
      me={{ id: me.id, name: me.displayName, role: me.role }}
      members={trip.members.map((m) => ({ id: m.id, name: m.displayName, role: m.role }))}
      polls={polls}
      syncUrl={process.env.NEXT_PUBLIC_SYNC_URL ?? "ws://localhost:1234"}
    />
  );
}
