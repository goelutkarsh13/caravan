import { createHash, randomBytes } from "node:crypto";

/** Secret kept in the member's browser cookie. */
export function newDeviceKey(): string {
  return randomBytes(32).toString("base64url");
}

export function hashDeviceKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/** 12 URL-safe characters, 72 bits of randomness. */
export function newInviteCode(): string {
  return randomBytes(9).toString("base64url");
}
