import type { z } from "zod";
import { AppError } from "./errors.ts";

/** Parse untrusted input with a zod schema, turning failures into a 400 with field messages. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const fields = result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    const first = fields[0];
    throw new AppError(
      "bad_request",
      first ? (first.path ? `${first.path}: ${first.message}` : first.message) : "Invalid request.",
      { fields },
    );
  }
  return result.data;
}
