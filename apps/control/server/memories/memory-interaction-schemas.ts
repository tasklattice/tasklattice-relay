import { z } from "zod";

export const updateProfileSchema = z.object({
  mission: z.string().max(4_000).optional(),
  disposition: z.object({
    skepticism: z.number().int().min(1).max(5),
    literalism: z.number().int().min(1).max(5),
    empathy: z.number().int().min(1).max(5),
  }).optional(),
});

export const createDirectiveSchema = z.object({
  name: z.string().trim().min(1).max(160),
  content: z.string().trim().min(1).max(2_000),
  priority: z.number().int().min(0).max(100).optional(),
  isActive: z.boolean().optional(),
  tags: z.array(z.string().trim().min(1).max(64)).max(16).optional(),
});

export const createMentalModelSchema = z.object({
  name: z.string().trim().min(1).max(160),
  sourceQuery: z.string().trim().min(1).max(2_000),
  tags: z.array(z.string().trim().min(1).max(64)).max(16).optional(),
  maxTokens: z.number().int().min(128).max(8_192).optional(),
});

export const recallSchema = z.object({
  query: z.string().trim().min(1).max(4_000),
  maxItems: z.number().int().min(1).max(30).optional(),
  budget: z.enum(["low", "mid", "high"]).optional(),
  types: z.array(z.enum(["fact", "experience", "insight"])).optional(),
});

export const reflectSchema = z.object({
  query: z.string().trim().min(1).max(4_000),
  budget: z.enum(["low", "mid", "high"]).optional(),
  context: z.string().trim().max(2_000).optional(),
  maxTokens: z.number().int().min(128).max(8_192).optional(),
});

export const retainSchema = z.object({
  content: z.string().trim().min(1).max(32_000),
  context: z.string().trim().max(500).optional(),
  documentId: z.string().trim().max(200).optional(),
  timestamp: z.string().trim().max(64).optional(),
  tags: z.array(z.string().trim().min(1).max(64)).max(16).optional(),
  async: z.boolean().optional(),
});
