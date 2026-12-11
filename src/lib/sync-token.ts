import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Short-lived token that lets a browser open the itinerary WebSocket.
 *
 * The member's real credential is an httpOnly cookie on the Next.js origin,
 * which the sync server (a different origin) cannot read. So Next.js, after
 * checking the cookie, mints this HMAC-signed token and the client hands it
 * to Hocuspocus. Both processes share SYNC_TOKEN_SECRET.
 */
export interface SyncClaims {
  tripId: string;
  memberId: string;
  name: string;
  /** Expiry, seconds since epoch. */
  exp: number;
}

export const SYNC_TOKEN_TTL_SECONDS = 10 * 60;

export function docNameForTrip(tripId: string): string {
  return `trip:${tripId}`;
}

export function tripIdFromDocName(documentName: string): string | null {
  return documentName.startsWith("trip:") ? documentName.slice(5) : null;
}

function getSecret(secret?: string): string {
  const s = secret ?? process.env.SYNC_TOKEN_SECRET;
  if (!s || s.length < 16) {
    throw new Error("SYNC_TOKEN_SECRET must be set (at least 16 characters)");
  }
  return s;
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function createSyncToken(
  claims: Omit<SyncClaims, "exp">,
  opts: { secret?: string; ttlSeconds?: number; now?: number } = {},
): string {
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  const full: SyncClaims = {
    ...claims,
    exp: now + (opts.ttlSeconds ?? SYNC_TOKEN_TTL_SECONDS),
  };
  const payload = Buffer.from(JSON.stringify(full)).toString("base64url");
  return `${payload}.${sign(payload, getSecret(opts.secret))}`;
}

/** Returns the claims, or null if the token is malformed, forged or expired. */
export function verifySyncToken(
  token: string,
  opts: { secret?: string; now?: number } = {},
): SyncClaims | null {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;

  const expected = Buffer.from(sign(payload, getSecret(opts.secret)));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return null;
  }

  let claims: SyncClaims;
  try {
    claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== "number" || claims.exp <= now) return null;
  if (typeof claims.tripId !== "string" || typeof claims.memberId !== "string") {
    return null;
  }
  return claims;
}
