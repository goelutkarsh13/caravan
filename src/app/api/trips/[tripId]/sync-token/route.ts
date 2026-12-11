import { currentMember } from "@/server/identity";
import { createSyncToken } from "@/lib/sync-token";

/**
 * Exchanges the member cookie for a short-lived token the browser can present
 * to the sync server. Called on every (re)connect, so tokens can stay short.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await ctx.params;
  const member = await currentMember(tripId);
  if (!member) return new Response("Not a member of this trip", { status: 403 });
  const token = createSyncToken({ tripId, memberId: member.id, name: member.displayName });
  return new Response(token, {
    headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" },
  });
}
