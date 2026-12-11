import { describe, expect, it } from "vitest";
import { createSyncToken, verifySyncToken } from "./sync-token";

const secret = "test-secret-0123456789";
const claims = { tripId: "trip1", memberId: "m1", name: "Ana" };

describe("sync token", () => {
  it("round-trips valid claims", () => {
    const token = createSyncToken(claims, { secret });
    expect(verifySyncToken(token, { secret })).toMatchObject(claims);
  });

  it("rejects a token signed with another secret", () => {
    const token = createSyncToken(claims, { secret: "another-secret-9876543210" });
    expect(verifySyncToken(token, { secret })).toBeNull();
  });

  it("rejects a token whose claims were edited", () => {
    const token = createSyncToken(claims, { secret });
    const [, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...claims, tripId: "trip2", exp: 9e9 })).toString(
      "base64url",
    );
    expect(verifySyncToken(`${forged}.${sig}`, { secret })).toBeNull();
  });

  it("rejects an expired token", () => {
    const token = createSyncToken(claims, { secret, now: 1000, ttlSeconds: 60 });
    expect(verifySyncToken(token, { secret, now: 1059 })).not.toBeNull();
    expect(verifySyncToken(token, { secret, now: 1060 })).toBeNull();
  });

  it("rejects garbage", () => {
    expect(verifySyncToken("", { secret })).toBeNull();
    expect(verifySyncToken("a.b.c", { secret })).toBeNull();
  });
});
