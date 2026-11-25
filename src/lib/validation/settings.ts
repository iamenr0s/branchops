import { z } from "zod";

export const MAX_IMPORTANCE = 5;

export const repoSettingsInputSchema = z.object({
  repoId: z.string().trim().min(3).max(200).regex(/^[\w.-]+\/[\w.-]+$/, "Expected owner/name"),
  patch: z
    .object({
      included: z.boolean().optional(),
      favourite: z.boolean().optional(),
      group: z.string().trim().max(60).nullable().optional().transform((g) => (g === "" ? null : g)),
      importance: z.number().int().min(0).max(MAX_IMPORTANCE).optional(),
    })
    .strict()
    .refine((p) => Object.values(p).some((v) => v !== undefined), "Nothing to update"),
});
export type RepoSettingsInput = z.infer<typeof repoSettingsInputSchema>;
