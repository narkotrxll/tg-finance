import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Constant-time password comparison (hashing first makes both buffers the same length).
 */
export function passwordsMatch(entered: string, expected: string): boolean {
  const a = createHash("sha256").update(entered, "utf8").digest();
  const b = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(a, b);
}

/**
 * In-memory brute-force protection for the bot password:
 * after `maxAttempts` wrong passwords the user is locked out for `lockMs`.
 */
export class LoginAttemptLimiter {
  private failures = new Map<string, number>();
  private lockedUntil = new Map<string, number>();

  constructor(
    private readonly maxAttempts = 5,
    private readonly lockMs = 15 * 60 * 1000,
    private readonly now: () => number = () => Date.now()
  ) {}

  public get lockMinutes(): number {
    return Math.ceil(this.lockMs / 60000);
  }

  /** Minutes until the user may try again, or 0 if not locked. */
  public lockedMinutesLeft(userId: string): number {
    const until = this.lockedUntil.get(userId) || 0;
    const left = until - this.now();
    return left > 0 ? Math.ceil(left / 60000) : 0;
  }

  /** Registers a wrong password and returns the number of attempts left (0 = now locked). */
  public registerFailure(userId: string): number {
    const count = (this.failures.get(userId) || 0) + 1;
    if (count >= this.maxAttempts) {
      this.failures.delete(userId);
      this.lockedUntil.set(userId, this.now() + this.lockMs);
      return 0;
    }
    this.failures.set(userId, count);
    return this.maxAttempts - count;
  }

  public reset(userId: string): void {
    this.failures.delete(userId);
    this.lockedUntil.delete(userId);
  }
}
