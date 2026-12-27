import crypto from "node:crypto";

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (password.length > 128 || !/^[a-f0-9]{32}:[a-f0-9]{128}$/i.test(storedHash)) return false;
  const [salt, keyHex] = storedHash.split(":");
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(keyHex, "hex");
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

export function generateBearerToken(): string {
  return `twg_${crypto.randomBytes(24).toString("hex")}`;
}

export function isBearerToken(token: string): boolean {
  return /^twg_[a-f0-9]{48}$/.test(token);
}

// Store only a digest of a high-entropy bearer credential, not the credential itself.
export function hashBearerToken(token: string): string {
  return "sha256:" + crypto.createHash("sha256").update(token).digest("hex");
}

export function generateShortId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(16).toString("hex").toUpperCase()}`;
}

export function computeCartHash(
  userId: string,
  restaurantId: string,
  items: Array<{ dishId: string; quantity: number }>
): string {
  const normalized = [...items]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((i) => `${i.dishId}:${i.quantity}`)
    .join("|");
  return crypto
    .createHash("sha256")
    .update(`${userId}::${restaurantId}::${normalized}`)
    .digest("hex");
}
