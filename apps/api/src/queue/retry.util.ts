// Real retry-with-exponential-backoff, used by InlineQueueService since
// there's no BullMQ underneath it to provide this natively (BullMQ's own
// driver configures attempts/backoff as native job options instead — see
// bullmq-queue.service.ts). Pure and unit-testable with fake timers.
export async function withRetry<T>(
  fn: () => Promise<T>,
  { attempts = 3, backoffMs = 1000 }: { attempts?: number; backoffMs?: number } = {},
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const isLastAttempt = attempt === attempts - 1;
      if (!isLastAttempt) {
        const delay = backoffMs * 2 ** attempt;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }
  throw lastError;
}
