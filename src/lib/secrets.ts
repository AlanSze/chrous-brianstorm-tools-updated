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
 * Compare a plaintext secret to a stored SHA-256 digest.
 * The digest itself is never accepted as the secret.
 */
export function secretsMatch(given: string, stored: string) {
  if (!given || !stored) return false;
  return digestsEqual(hashSecret(given), stored);
}

/** Normalize a verified secret to its hashed storage form. */
export function hashedForm(given: string) {
  return hashSecret(given);
}
