"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { rotateInviteAction } from "@/app/t/[tripId]/actions";
import { SERVER_DATA_CHANGED } from "@/lib/sync-protocol";
import type { PollResult } from "@/server/polls";
import { colorFor, useConnection, usePresence, useTripSync } from "@/hooks/useTripSync";
import { Itinerary } from "./Itinerary";
import { Polls } from "./Polls";

interface Member {
  id: string;
  name: string;
  role: string;
}

export function TripRoom(props: {
  trip: { id: string; name: string; destination: string | null; inviteCode: string };
  me: Member;
  members: Member[];
  polls: PollResult[];
  syncUrl: string;
}) {
  const { trip, me, members, polls, syncUrl } = props;
  const router = useRouter();
  const refresh = useCallback(() => router.refresh(), [router]);
  const meStable = useMemo(() => ({ id: me.id, name: me.name }), [me.id, me.name]);
  const sync = useTripSync({ tripId: trip.id, syncUrl, me: meStable, onServerDataChanged: refresh });
  const connection = useConnection(sync?.provider);
  const presence = usePresence(sync?.provider);

  const names = useMemo(() => new Map(members.map((m) => [m.id, m.name])), [members]);
  const memberName = useCallback((id: string) => (id === me.id ? "you" : names.get(id) ?? "someone"), [names, me.id]);

  const broadcast = useCallback(() => {
    refresh();
    sync?.provider.sendStateless(SERVER_DATA_CHANGED);
  }, [refresh, sync]);

  // Let everyone know a new member arrived, so their member lists update.
  const announced = useRef(false);
  useEffect(() => {
    if (!sync || announced.current) return;
    const onSynced = () => {
      if (announced.current) return;
      announced.current = true;
      sync.provider.sendStateless(SERVER_DATA_CHANGED);
    };
    sync.provider.on("synced", onSynced);
    return () => {
      sync.provider.off("synced", onSynced);
    };
  }, [sync]);

  // Votes are server data: refetch when returning to the tab or reconnecting.
  useEffect(() => {
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);
  useEffect(() => {
    if (connection.status === "connected") refresh();
  }, [connection.status, refresh]);

  const online = new Set(presence.map((p) => p.memberId));

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">{trip.name}</h1>
          {trip.destination && <p className="text-stone-600">{trip.destination}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {members.map((m) => (
              <span
                key={m.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white px-2.5 py-0.5 text-sm"
                title={online.has(m.id) ? "Here now" : "Away"}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: online.has(m.id) ? colorFor(m.id) : "#d6d3d1" }}
                />
                {m.name}
                {m.id === me.id && <span className="text-stone-400">(you)</span>}
                {m.role === "ORGANISER" && <span className="text-xs text-stone-400">organiser</span>}
              </span>
            ))}
          </div>
        </div>
        <div className="space-y-2 text-right">
          <SyncStatus status={connection.status} unsynced={connection.unsynced} />
          <InviteLink tripId={trip.id} code={trip.inviteCode} canReset={me.role === "ORGANISER"} onChanged={broadcast} />
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-[3fr_2fr]">
        {sync ? (
          <Itinerary
            doc={sync.doc}
            undo={sync.undo}
            me={me}
            presence={presence}
            myClientId={sync.doc.clientID}
            setFocus={(itemId) => sync.provider.setAwarenessField("focusItemId", itemId)}
            memberName={memberName}
          />
        ) : (
          <p className="text-sm text-stone-500">Loading itinerary…</p>
        )}
        <Polls
          tripId={trip.id}
          polls={polls}
          me={me}
          memberName={memberName}
          memberCount={members.length}
          onChanged={broadcast}
        />
      </div>
    </div>
  );
}

function SyncStatus({ status, unsynced }: { status: string; unsynced: number }) {
  const [label, color] =
    status === "connected"
      ? unsynced > 0
        ? ["Saving…", "bg-amber-400"]
        : ["All changes synced", "bg-emerald-500"]
      : status === "connecting"
        ? ["Connecting…", "bg-amber-400"]
        : ["Offline: edits are saved on this device and will sync", "bg-stone-400"];
  return (
    <p className="inline-flex items-center gap-2 text-sm text-stone-600" role="status">
      <span className={`h-2 w-2 rounded-full ${color}`} />
      {label}
    </p>
  );
}

function InviteLink({
  tripId,
  code,
  canReset,
  onChanged,
}: {
  tripId: string;
  code: string;
  canReset: boolean;
  onChanged: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const url = `${origin}/join/${code}`;
  return (
    <div className="flex items-center justify-end gap-2">
      <button
        className="btn"
        onClick={async () => {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? "Copied" : "Copy invite link"}
      </button>
      {canReset && (
        <button
          className="btn-ghost text-xs"
          title="Make a new link. The old one stops working."
          onClick={async () => {
            if (!window.confirm("Reset the invite link? The old link will stop working.")) return;
            const res = await rotateInviteAction(tripId);
            if (res.ok) onChanged();
          }}
        >
          Reset link
        </button>
      )}
    </div>
  );
}
