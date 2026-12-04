import { z } from "zod";

export const adminLoginSchema = z.object({
  username: z.string().trim().min(1, "Enter the username.").max(64),
  password: z.string().min(1, "Enter the password.").max(256),
});

export const adminSetupSchema = z
  .object({
    username: z
      .string()
      .trim()
      .min(3, "Usernames need at least 3 characters.")
      .max(64, "Usernames can have at most 64 characters.")
      .regex(/^[A-Za-z0-9._-]+$/, "Use only letters, numbers, dots, dashes and underscores in the username."),
    password: z.string().min(12, "Passwords need at least 12 characters.").max(256, "Passwords can have at most 256 characters."),
    confirm: z.string(),
    setupToken: z.string().max(256).optional(),
  })
  .refine((d) => d.password === d.confirm, { message: "The two passwords don't match.", path: ["confirm"] });
