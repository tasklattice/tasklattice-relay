import { z } from "zod";

export const curateSchema = z.object({
  curationStatus: z.enum(["pending", "approved", "excluded"]).optional(),
  curatedNote: z.string().trim().max(1000).nullable().optional(),
  redact: z.boolean().optional(),
}).strict();

export const exportSchema = z.object({
  format: z.enum(["atif-jsonl", "dpo-pairs"]).default("atif-jsonl"),
  includePending: z.boolean().optional(),
}).strict();
