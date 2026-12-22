import { z } from "zod";

const uuid = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

export const priceItemSchema = z
  .object({
    id: uuid,
    revision: z.string().regex(/^[a-f0-9]{32}$/),
    priceCents: z.number().int().min(1).max(1_000_000),
    confirmExtreme: z.boolean(),
  })
  .strict();

export const priceRequestSchema = z
  .object({
    vendorId: uuid,
    requestKey: z.string().regex(/^[A-Za-z0-9_-]{16,80}$/),
    items: z.array(priceItemSchema).min(1).max(80),
  })
  .strict();

export const proofSchema = z
  .object({
    version: z.literal("owner-import-prices-v1"),
    actorId: uuid,
    vendorId: uuid,
    requestKey: z.string().regex(/^[A-Za-z0-9_-]{16,80}$/),
    digest: z.string().regex(/^[a-f0-9]{64}$/),
    expiresAt: z.number().int(),
    signature: z.string().min(20).max(200),
  })
  .strict();

export const commitRequestSchema = priceRequestSchema
  .extend({ proof: proofSchema })
  .strict();

export const receiptRequestSchema = z
  .object({
    vendorId: uuid,
    requestKey: z.string().regex(/^[A-Za-z0-9_-]{16,80}$/),
  })
  .strict();

export type PriceItemInput = z.infer<typeof priceItemSchema>;
export type PriceRequestInput = z.infer<typeof priceRequestSchema>;
export type ProofInput = z.infer<typeof proofSchema>;
export type CommitRequestInput = z.infer<typeof commitRequestSchema>;
