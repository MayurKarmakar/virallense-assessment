import { z } from "zod";

/** Server-side settings, validated once. Fails at boot (next.config.ts imports this). */
const ServerEnv = z.object({
  /** Where the Next server forwards `/api/*`. Never exposed to the browser. */
  API_URL: z.url().default("http://localhost:4000"),
});

const rawApiUrl = process.env["API_URL"];
export const serverEnv = ServerEnv.parse({ API_URL: rawApiUrl === "" ? undefined : rawApiUrl });
