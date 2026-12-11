/**
 * The itinerary sync server.
 *
 * One small, always-on Node process running Hocuspocus. Browsers keep a
 * WebSocket open to it per trip; it relays Yjs updates and awareness
 * (presence) between them and persists the merged document to Postgres.
 *
 * Next.js (which may run on serverless hosting) never holds sockets. The two
 * processes share only the database and SYNC_TOKEN_SECRET.
 */
import { Database } from "@hocuspocus/extension-database";
import { Server } from "@hocuspocus/server";
import type { Db } from "../src/server/db.ts";
import { SERVER_DATA_CHANGED, tripIdFromDocName } from "../src/lib/sync-protocol.ts";
import { verifySyncToken } from "../src/lib/sync-token.ts";

export interface SyncContext {
  tripId: string;
  memberId: string;
  name: string;
}

export function createSyncServer(opts: {
  db: Db;
  port?: number;
  secret?: string;
  /** Delay before persisting after a change, in ms. */
  debounce?: number;
  quiet?: boolean;
}) {
  const { db } = opts;

  return new Server<SyncContext>({
    port: opts.port ?? 1234,
    quiet: opts.quiet ?? false,
    debounce: opts.debounce ?? 2_000,
    maxDebounce: 10_000,
    stopOnSignals: false,
    // Limit what an unauthenticated socket can make us buffer.
    websocketOptions: { maxPayload: 2 * 1024 * 1024 },

    async onAuthenticate({ token, documentName }) {
      const claims = verifySyncToken(token, { secret: opts.secret });
      const tripId = tripIdFromDocName(documentName);
      if (!claims || !tripId || claims.tripId !== tripId) {
        throw new Error("Not authorized");
      }
      // Tokens are short-lived, but also check that the member still exists.
      const member = await db.member.findUnique({
        where: { id: claims.memberId },
        select: { tripId: true },
      });
      if (member?.tripId !== tripId) throw new Error("Not authorized");
      return { tripId, memberId: claims.memberId, name: claims.name } satisfies SyncContext;
    },

    async onStateless({ payload, document, connection }) {
      // Relay "something server-authoritative changed, refetch" to the other
      // people on the trip. Ignore anything else a client might send.
      if (payload === SERVER_DATA_CHANGED) {
        document.broadcastStateless(payload, (c) => c !== connection);
      }
    },

    async onRequest({ request, response }) {
      if (request.url === "/healthz") {
        response.writeHead(200, { "Content-Type": "text/plain" });
        response.end("ok");
        throw null; // handled; stop the default response
      }
    },

    extensions: [
      new Database({
        async fetch({ documentName }) {
          const tripId = tripIdFromDocName(documentName);
          if (!tripId) return null;
          const row = await db.tripDoc.findUnique({ where: { tripId } });
          return row ? new Uint8Array(row.state) : null;
        },
        async store({ documentName, state }) {
          const tripId = tripIdFromDocName(documentName);
          if (!tripId) return;
          // Each store writes the full merged state of the in-memory doc.
          // Hocuspocus runs stores for a document one at a time (saveMutex),
          // so an older snapshot can never overwrite a newer one.
          const bytes = new Uint8Array(state);
          await db.tripDoc.upsert({
            where: { tripId },
            update: { state: bytes },
            create: { tripId, state: bytes },
          });
        },
      }),
    ],
  });
}
