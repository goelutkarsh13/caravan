import { z } from "zod";

export const optionSchema = z
  .object({
    label: z.string().trim().min(1).max(120),
    // Only http(s): these are rendered as links, and a javascript: URL
    // would run in another member's browser when clicked.
    url: z
      .url({ protocol: /^https?$/ })
      .max(500)
      .optional()
      .or(z.literal("").transform(() => undefined)),
    startDate: z.iso.date().optional(),
    endDate: z.iso.date().optional(),
  })
  .refine((o) => !o.startDate || !o.endDate || o.endDate >= o.startDate, {
    message: "The end date is before the start date.",
  });
