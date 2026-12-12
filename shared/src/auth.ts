import { z } from "zod";

export const Email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: "Enter a valid email address." }).max(254));

export const NewPassword = z
  .string()
  .min(10, "Use at least 10 characters.")
  .max(128, "Use at most 128 characters.");

export const SignupBody = z.object({ email: Email, password: NewPassword });
export type SignupBody = z.infer<typeof SignupBody>;

export const LoginBody = z.object({ email: Email, password: z.string().min(1).max(128) });
export type LoginBody = z.infer<typeof LoginBody>;

export const DeleteAccountBody = z.object({ password: z.string().min(1).max(128) });
export type DeleteAccountBody = z.infer<typeof DeleteAccountBody>;

export const User = z.object({
  id: z.uuid(),
  email: z.string(),
  createdAt: z.iso.datetime(),
});
export type User = z.infer<typeof User>;

export const Limits = z.object({
  maxUploadBytes: z.number().int(),
  maxPagesPerDocument: z.number().int(),
  maxDocuments: z.number().int(),
  maxQuestionsPerDay: z.number().int(),
});
export type Limits = z.infer<typeof Limits>;

export const Usage = z.object({
  documents: z.number().int(),
  questionsToday: z.number().int(),
});
export type Usage = z.infer<typeof Usage>;

export const MeResponse = z.object({ user: User, limits: Limits, usage: Usage });
export type MeResponse = z.infer<typeof MeResponse>;
