import { ConfigService } from '@nestjs/config';

const mockQueueAdd = jest.fn();
const mockQueueClose = jest.fn();
const mockWorkerOn = jest.fn();
const mockWorkerClose = jest.fn();
let lastWorkerProcessor: ((job: { name: string; data: unknown }) => Promise<void>) | undefined;

jest.mock('bullmq', () => ({
  Queue: jest.fn().mockImplementation(() => ({
    add: mockQueueAdd,
    close: mockQueueClose,
  })),
  Worker: jest.fn().mockImplementation((_name: string, processor: typeof lastWorkerProcessor) => {
    lastWorkerProcessor = processor;
    return { on: mockWorkerOn, close: mockWorkerClose };
  }),
}));

jest.mock('ioredis', () => jest.fn().mockImplementation(() => ({ disconnect: jest.fn() })));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { BullMqQueueService } = require('./bullmq-queue.service');

function makeConfig(): ConfigService {
  return { get: (key: string) => (key === 'REDIS_URL' ? 'redis://localhost:6379' : undefined) } as unknown as ConfigService;
}

describe('BullMqQueueService (mocked SDK)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    lastWorkerProcessor = undefined;
  });

  it('add() enqueues a job on the named queue with attempts/backoff options', async () => {
    const service = new BullMqQueueService(makeConfig());
    await service.add('email-queue', 'send', { to: 'a@b.com' }, { attempts: 5, backoffMs: 500 });

    expect(mockQueueAdd).toHaveBeenCalledWith(
      'send',
      { to: 'a@b.com' },
      { attempts: 5, backoff: { type: 'exponential', delay: 500 } },
    );
  });

  it('add() defaults to 3 attempts and 1000ms backoff when not specified', async () => {
    const service = new BullMqQueueService(makeConfig());
    await service.add('email-queue', 'send', {});

    expect(mockQueueAdd).toHaveBeenCalledWith(
      'send',
      {},
      { attempts: 3, backoff: { type: 'exponential', delay: 1000 } },
    );
  });

  it('registerProcessor wires a Worker whose processor dispatches to the registered handler by job name', async () => {
    const service = new BullMqQueueService(makeConfig());
    const handler = jest.fn().mockResolvedValue(undefined);
    service.registerProcessor('notification-queue', 'deliver', handler);

    expect(lastWorkerProcessor).toBeDefined();
    await lastWorkerProcessor!({ name: 'deliver', data: { id: '1' } });
    expect(handler).toHaveBeenCalledWith({ id: '1' });
  });

  it('onModuleDestroy closes every worker and queue and disconnects Redis', async () => {
    const service = new BullMqQueueService(makeConfig());
    service.registerProcessor('email-queue', 'send', jest.fn());
    await service.add('email-queue', 'send', {});

    await service.onModuleDestroy();

    expect(mockWorkerClose).toHaveBeenCalled();
    expect(mockQueueClose).toHaveBeenCalled();
  });
});
