import { InlineQueueService } from './inline-queue.service';

describe('InlineQueueService', () => {
  let service: InlineQueueService;

  beforeEach(() => {
    service = new InlineQueueService();
  });

  it('runs the registered handler with the job data', async () => {
    const handler = jest.fn().mockResolvedValue(undefined);
    service.registerProcessor('q1', 'job1', handler);

    await service.add('q1', 'job1', { hello: 'world' });
    await service.waitForIdle();

    expect(handler).toHaveBeenCalledWith({ hello: 'world' });
  });

  it('does not block the caller — add() resolves before the handler necessarily has', async () => {
    let handlerStarted = false;
    service.registerProcessor('q1', 'slow', async () => {
      handlerStarted = true;
    });

    await service.add('q1', 'slow', {});
    // add() only schedules the job (via setImmediate) — it does not
    // guarantee the handler ran synchronously within this await.
    expect(handlerStarted).toBe(false);

    await service.waitForIdle();
    expect(handlerStarted).toBe(true);
  });

  it('retries a failing handler up to the configured attempts before giving up', async () => {
    const handler = jest
      .fn()
      .mockRejectedValueOnce(new Error('boom 1'))
      .mockRejectedValueOnce(new Error('boom 2'))
      .mockResolvedValueOnce(undefined);
    service.registerProcessor('q1', 'flaky', handler);

    await service.add('q1', 'flaky', {}, { attempts: 3, backoffMs: 1 });
    await service.waitForIdle();

    expect(handler).toHaveBeenCalledTimes(3);
  });

  it('logs and does not throw when no processor is registered for a job', async () => {
    await expect(service.add('unknown-queue', 'unknown-job', {})).resolves.toBeUndefined();
  });

  it('waitForIdle resolves even with no jobs in flight', async () => {
    await expect(service.waitForIdle()).resolves.toBeUndefined();
  });
});
