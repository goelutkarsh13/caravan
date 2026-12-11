import { describe, expect, it } from "vitest";
import { optionSchema } from "./validation";

describe("poll option validation", () => {
  it("accepts http(s) links and an empty link", () => {
    expect(optionSchema.safeParse({ label: "Flat", url: "https://airbnb.com/rooms/1" }).success).toBe(true);
    expect(optionSchema.safeParse({ label: "Flat", url: "" }).data?.url).toBeUndefined();
  });

  it("rejects links that could run script when clicked", () => {
    for (const url of ["javascript:alert(1)", "data:text/html,<script>1</script>", "vbscript:x"]) {
      expect(optionSchema.safeParse({ label: "x", url }).success).toBe(false);
    }
  });

  it("rejects an end date before the start date", () => {
    expect(optionSchema.safeParse({ label: "x", startDate: "2027-05-10", endDate: "2027-05-03" }).success).toBe(false);
    expect(optionSchema.safeParse({ label: "x", startDate: "2027-05-03", endDate: "2027-05-10" }).success).toBe(true);
  });
});
