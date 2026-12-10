import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export function tokensMatch(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function isValidPin(pin: unknown): pin is string {
  return typeof pin === 'string' && /^\d{4}$/.test(pin);
}

export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pin, salt, 32);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPin(pin: string, stored: string): Promise<boolean> {
  const [scheme, saltHex, keyHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !keyHex) return false;
  const key = await scrypt(pin, Buffer.from(saltHex, 'hex'), 32);
  const expected = Buffer.from(keyHex, 'hex');
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/**
 * A 4-digit PIN has only 10,000 values, so a child could guess it.
 * After MAX_FAILURES wrong tries the PIN is locked for LOCK_MS.
 */
export class PinGuard {
  static readonly MAX_FAILURES = 5;
  static readonly LOCK_MS = 5 * 60 * 1000;
  private failures = 0;
  private lockedUntil = 0;

  lockedFor(now: number): number {
    return Math.max(0, this.lockedUntil - now);
  }

  recordFailure(now: number): void {
    this.failures++;
    if (this.failures >= PinGuard.MAX_FAILURES) {
      this.failures = 0;
      this.lockedUntil = now + PinGuard.LOCK_MS;
    }
  }

  recordSuccess(): void {
    this.failures = 0;
  }
}
