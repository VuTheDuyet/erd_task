import { createHash, randomBytes } from 'crypto';

// Refresh tokens and password-reset tokens are high-entropy random strings,
// not low-entropy secrets like passwords — a fast SHA-256 hash is the
// standard choice for these (Argon2 is reserved for passwords, where the
// slow hash matters because the input entropy is low).
export function generateOpaqueToken(): string {
  return randomBytes(32).toString('hex');
}

export function hashOpaqueToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
