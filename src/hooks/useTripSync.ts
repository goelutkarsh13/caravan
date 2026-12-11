"use client";

import { HocuspocusProvider } from "@hocuspocus/provider";
import { useEffect, useState, useSyncExternalStore } from "react";
import { IndexeddbPersistence } from "y-indexeddb";
import * as Y from "yjs";
import { roots, snapshot, type ItinerarySnapshot } from "@/lib/itinerary/model";
import { SERVER_DATA_CHANGED, docNameForTrip } from "@/lib/sync-protocol";

export type ConnectionState = "connecting" | "connected" | "disconnected";

export interface PresenceUser {
  clientId: number;
  memberId: string;
  name: string;
  color: string;
  /** The item this person is editing, if any. */
  focusItemId: string | null;
}

export interface TripSync {
  doc: Y.Doc;
  provider: HocuspocusProvider;
  undo: Y.UndoManager;
}

const COLORS = ["#0f766e", "#b45309", "#7c3aed", "#be123c", "#1d4ed8", "#4d7c0f", "#a21caf", "#c2410c"];

export function colorFor(memberId: string): string {
  let h = 0;
  for (const ch of memberId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}

/**
 * Opens the trip's itinerary document.
 *
 * Three layers, all holding the same Y.Doc:
 *  - IndexedDB: the doc is saved on this device on every change, so it opens
 *    instantly and keeps working offline (including across reloads).
 *  - Hocuspocus provider: syncs with the server and other members whenever
 *    there is a connection, retrying with backoff when there isn't. On
 *    reconnect, Yjs exchanges state vectors and sends only what's missing.
 *  - Awareness: ephemeral presence (who is here, what they're editing).
 */
export function useTripSync(opts: {
  tripId: string;
  syncUrl: string;
  me: { id: string; name: string };
  onServerDataChanged: () => void;
}): TripSync | null {
  const { tripId, syncUrl, me, onServerDataChanged } = opts;
  const [sync, setSync] = useState<TripSync | null>(null);

  useEffect(() => {
    const doc = new Y.Doc();
    const name = docNameForTrip(tripId);
    const local = new IndexeddbPersistence(`caravan:${name}`, doc);
    const provider = new HocuspocusProvider({
      url: syncUrl,
      name,
      document: doc,
      // Fetched on every (re)connect, so an expired token is simply replaced.
      token: async () => {
        const res = await fetch(`/api/trips/${tripId}/sync-token`, { cache: "no-store" });
        if (!res.ok) throw new Error("Could not get a sync token");
        return res.text();
      },
      onStateless: ({ payload }) => {
        if (payload === SERVER_DATA_CHANGED) onServerDataChanged();
      },
    });
    provider.setAwarenessField("user", { memberId: me.id, name: me.name, color: colorFor(me.id) });
    const { days, items } = roots(doc);
    // Only local edits are undoable: undo never reverts someone else's work.
    const undo = new Y.UndoManager([days, items], { captureTimeout: 600 });
    setSync({ doc, provider, undo });

    // Browsers know about lost connectivity before a dead socket times out.
    // Drop the socket right away so the UI says "offline", and reconnect as
    // soon as the network is back instead of waiting for the next retry.
    const goOffline = () => provider.disconnect();
    const goOnline = () => void provider.connect();
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);

    return () => {
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
      undo.destroy();
      provider.destroy();
      void local.destroy();
      doc.destroy();
    };
    // onServerDataChanged is read once; callers pass a stable callback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripId, syncUrl, me.id, me.name]);

  return sync;
}

function subscribeDoc(doc: Y.Doc) {
  let cached = snapshot(doc);
  const listeners = new Set<() => void>();
  doc.on("update", () => {
    cached = snapshot(doc);
    listeners.forEach((l) => l());
  });
  return {
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    get: () => cached,
  };
}

const docStores = new WeakMap<Y.Doc, ReturnType<typeof subscribeDoc>>();
const EMPTY: ItinerarySnapshot = { days: [], itemsByDay: {}, unscheduled: [] };

/** A React view of the itinerary that re-renders on every local or remote change. */
export function useItinerary(doc: Y.Doc | undefined): ItinerarySnapshot {
  let store = doc ? docStores.get(doc) : undefined;
  if (doc && !store) {
    store = subscribeDoc(doc);
    docStores.set(doc, store);
  }
  return useSyncExternalStore(
    store?.subscribe ?? (() => () => {}),
    store?.get ?? (() => EMPTY),
    () => EMPTY,
  );
}

export function useConnection(provider: HocuspocusProvider | undefined) {
  const [state, setState] = useState<{ status: ConnectionState; unsynced: number }>({
    status: "connecting",
    unsynced: 0,
  });
  useEffect(() => {
    if (!provider) return;
    const onStatus = ({ status }: { status: ConnectionState }) =>
      setState((s) => ({ ...s, status }));
    const onUnsynced = ({ number }: { number: number }) =>
      setState((s) => ({ ...s, unsynced: number }));
    provider.on("status", onStatus);
    provider.on("unsyncedChanges", onUnsynced);
    return () => {
      provider.off("status", onStatus);
      provider.off("unsyncedChanges", onUnsynced);
    };
  }, [provider]);
  return state;
}

export function usePresence(provider: HocuspocusProvider | undefined): PresenceUser[] {
  const [users, setUsers] = useState<PresenceUser[]>([]);
  useEffect(() => {
    const awareness = provider?.awareness;
    if (!awareness) return;
    const update = () => {
      const list: PresenceUser[] = [];
      awareness.getStates().forEach((state, clientId) => {
        if (!state.user) return;
        list.push({
          clientId,
          memberId: state.user.memberId,
          name: state.user.name,
          color: state.user.color,
          focusItemId: state.focusItemId ?? null,
        });
      });
      setUsers(list);
    };
    update();
    awareness.on("change", update);
    return () => awareness.off("change", update);
  }, [provider]);
  return users;
}
