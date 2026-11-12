/**
 * Bounded exponential backoff for step retries (Member 3 — Orchestration).
 *
 * Delay for the retry that follows attempt N (1-based) is
 * `min(maxDelayMs, baseDelayMs * multiplier ** (N - 1))`, so with the
 * defaults the waits are 1s, 2s, 4s, 8s, ... capped at 30s. The formula is
 * deterministic (no jitter) so the retry schedule is easy to test and to
 * explain in the demo; jitter can be layered on by callers if needed.
 */

export interface RetryPolicy {
  /** Total attempts allowed, including the first try. Must be >= 1. */
  maxAttempts: number;
  /** Delay before the first retry, in milliseconds. */
  baseDelayMs: number;
  /** Upper bound for any single delay, in milliseconds. */
  maxDelayMs: number;
  /** Growth factor per attempt. Defaults to 2 (classic exponential). */
  multiplier?: number;
}

export const DEFAULT_RETRY_POLICY: Required<RetryPolicy> = {
  maxAttempts: 3,
  baseDelayMs: 1_000,
  maxDelayMs: 30_000,
  multiplier: 2,
};

function normalize(policy: RetryPolicy): Required<RetryPolicy> {
  const normalized = { ...DEFAULT_RETRY_POLICY, ...policy };
  if (!Number.isInteger(normalized.maxAttempts) || normalized.maxAttempts < 1) {
    throw new Error("RetryPolicy.maxAttempts must be an integer >= 1.");
  }
  if (!(normalized.baseDelayMs >= 0) || !(normalized.maxDelayMs >= 0)) {
    throw new Error("RetryPolicy delays must be >= 0.");
  }
  if (!(normalized.multiplier >= 1)) {
    throw new Error("RetryPolicy.multiplier must be >= 1.");
  }
  return normalized;
}

/**
 * Delay (ms) to wait before retrying, after `attempt` (1-based) has failed.
 * Returns 0 when no retry remains, so callers can use it directly.
 */
export function computeBackoffDelayMs(attempt: number, policy: RetryPolicy = DEFAULT_RETRY_POLICY): number {
  const { maxAttempts, baseDelayMs, maxDelayMs, multiplier } = normalize(policy);
  if (!Number.isInteger(attempt) || attempt < 1) {
    throw new Error("attempt must be a positive integer (1-based).");
  }
  if (attempt >= maxAttempts) return 0;
  return Math.min(maxDelayMs, baseDelayMs * multiplier ** (attempt - 1));
}

/** Whether another attempt is allowed after `attempt` (1-based) failed. */
export function shouldRetry(attempt: number, policy: RetryPolicy = DEFAULT_RETRY_POLICY): boolean {
  const { maxAttempts } = normalize(policy);
  return Number.isInteger(attempt) && attempt >= 1 && attempt < maxAttempts;
}
