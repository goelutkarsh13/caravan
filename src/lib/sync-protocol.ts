/** Shared by the browser, Next.js and the sync server. No Node-only imports. */

export function docNameForTrip(tripId: string): string {
  return `trip:${tripId}`;
}

export function tripIdFromDocName(documentName: string): string | null {
  return documentName.startsWith("trip:") ? documentName.slice(5) : null;
}

/**
 * Stateless message a client sends over the trip's socket after a
 * server-authoritative write (poll created, vote cast, someone joined).
 * The sync server relays it to everyone else on the trip, who refetch.
 * It carries no data, so a client can't use it to forge state.
 */
export const SERVER_DATA_CHANGED = "server-data-changed";
