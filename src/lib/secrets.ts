import { createHash, randomBytes, timingSafeEqual } from "crypto";

/** Mint a high-entropy secret returned once to the client. */
export function mintSecret(byteLength = 24) {
  return randomBytes(byteLength).toString("hex");
}

/** One-way hash for secrets stored in the persistence layer. */
export function hashSecret(secret: string) {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

function digestsEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Compare a plaintext secret to a stored value.
 * Accepts either a SHA-256 hex digest or a legacy plaintext hex secret
 * so rooms created before hashing still open after upgrade.
 */
export function secretsMatch(given: string, stored: string) {
  if (!given || !stored) return false;
  const hashed = hashSecret(given);
  if (digestsEqual(hashed, stored)) return true;
  // Legacy rows stored the plaintext hex secret directly.
  if (given.length === stored.length && given.length >= 24) {
    return digestsEqual(given, stored);
  }
  return false;
}

/** Prefer a hashed form when rewriting a matched legacy secret. */
export function hashedForm(given: string, stored: string) {
  if (digestsEqual(hashSecret(given), stored)) return stored;
  return hashSecret(given);
}
