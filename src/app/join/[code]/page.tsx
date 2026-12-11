import { redirect } from "next/navigation";
import { JoinForm } from "@/components/JoinForm";
import { getDb } from "@/server/db";
import { currentMember } from "@/server/identity";
import { findTripByInvite } from "@/server/trips";

export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const trip = await findTripByInvite(getDb(), code);
  if (!trip) {
    return (
      <div className="card mx-auto max-w-md text-center">
        <h1 className="text-lg font-semibold">This invite link has expired</h1>
        <p className="text-sm text-stone-600">Ask the organiser for a new one.</p>
      </div>
    );
  }
  if (await currentMember(trip.id)) redirect(`/t/${trip.id}`);

  return (
    <div className="mx-auto max-w-md space-y-4">
      <div>
        <p className="text-sm text-stone-500">You're invited to</p>
        <h1 className="text-2xl font-semibold">{trip.name}</h1>
        <p className="text-sm text-stone-600">
          {trip.destination ? `${trip.destination} · ` : ""}
          {trip._count.members} {trip._count.members === 1 ? "person" : "people"} so far
        </p>
      </div>
      <JoinForm inviteCode={code} />
    </div>
  );
}
