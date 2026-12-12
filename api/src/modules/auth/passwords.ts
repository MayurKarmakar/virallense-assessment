import { hash, verify } from "@node-rs/argon2";

// argon2id (the library default) with the OWASP-recommended baseline: 19 MiB, 2 passes, 1 lane.
const OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

export const hashPassword = (password: string) => hash(password, OPTIONS);

export async function verifyPassword(stored: string, password: string) {
  try {
    return await verify(stored, password);
  } catch {
    return false;
  }
}

let dummy: Promise<string> | undefined;
/** Spend the same time as a real check when the email is unknown, so timing doesn't reveal which emails exist. */
export async function burnPasswordCheck(password: string) {
  dummy ??= hashPassword("not-a-real-password-used-for-timing");
  await verifyPassword(await dummy, password);
}
