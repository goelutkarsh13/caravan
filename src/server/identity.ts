import "server-only";
import { cookies } from "next/headers";
import { getDb } from "./db.ts";
import { hashDeviceKey, newDeviceKey } from "./keys.ts";
import { findMember } from "./trips.ts";

/**
 * V1 has no accounts. Each browser gets a random key in an httpOnly cookie;
 * memberships are looked up by its hash. Losing the cookie means rejoining
 * through the invite link (accounts can be layered on later by attaching
 * device keys to a user).
 */
const COOKIE = "caravan_device";
const ONE_YEAR = 60 * 60 * 24 * 365;

export async function currentDeviceKeyHash(): Promise<string | null> {
  const key = (await cookies()).get(COOKIE)?.value;
  return key ? hashDeviceKey(key) : null;
}

/** Only callable from a server action or route handler (it may set a cookie). */
export async function ensureDeviceKeyHash(): Promise<string> {
  const jar = await cookies();
  let key = jar.get(COOKIE)?.value;
  if (!key) {
    key = newDeviceKey();
    jar.set(COOKIE, key, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: ONE_YEAR,
      path: "/",
    });
  }
  return hashDeviceKey(key);
}

export async function currentMember(tripId: string) {
  const hash = await currentDeviceKeyHash();
  return hash ? findMember(getDb(), tripId, hash) : null;
}
