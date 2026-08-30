import { ConflictException } from '@nestjs/common';
import { ProcessingStatus, RequestStatus } from '@prisma/client';

// Pure transition tables — no I/O, easy to unit test exhaustively in
// request-transitions.spec.ts. Kept separate from RequestsService so the
// state-machine rules read as a single source of truth instead of being
// scattered across if-statements in the service.

export const REQUEST_STATUS_TRANSITIONS: Record<RequestStatus, RequestStatus[]> = {
  DRAFT: [RequestStatus.SUBMITTED, RequestStatus.CANCELLED],
  SUBMITTED: [RequestStatus.CANCELLED, RequestStatus.CLOSED],
  CANCELLED: [],
  CLOSED: [],
};

export const PROCESSING_STATUS_TRANSITIONS: Record<ProcessingStatus, ProcessingStatus[]> = {
  NOT_RECEIVED: [ProcessingStatus.RECEIVED, ProcessingStatus.CANCELLED_BY_HANDLER],
  RECEIVED: [ProcessingStatus.IN_PROGRESS, ProcessingStatus.CANCELLED_BY_HANDLER],
  IN_PROGRESS: [
    ProcessingStatus.WAITING_FOR_CLIENT,
    ProcessingStatus.COMPLETED,
    ProcessingStatus.CANCELLED_BY_HANDLER,
  ],
  WAITING_FOR_CLIENT: [ProcessingStatus.IN_PROGRESS, ProcessingStatus.CANCELLED_BY_HANDLER],
  COMPLETED: [],
  CANCELLED_BY_HANDLER: [],
};

const TERMINAL_PROCESSING_STATUSES: ReadonlySet<ProcessingStatus> = new Set([
  ProcessingStatus.COMPLETED,
  ProcessingStatus.CANCELLED_BY_HANDLER,
]);

export function isTerminalProcessingStatus(status: ProcessingStatus): boolean {
  return TERMINAL_PROCESSING_STATUSES.has(status);
}

export function assertValidRequestStatusTransition(from: RequestStatus, to: RequestStatus): void {
  if (!REQUEST_STATUS_TRANSITIONS[from].includes(to)) {
    throw new ConflictException({
      code: 'INVALID_REQUEST_STATUS_TRANSITION',
      message: `Cannot transition request status from ${from} to ${to}`,
    });
  }
}

export function assertValidProcessingStatusTransition(
  from: ProcessingStatus | null,
  to: ProcessingStatus,
): void {
  if (from === null || !PROCESSING_STATUS_TRANSITIONS[from].includes(to)) {
    throw new ConflictException({
      code: 'INVALID_PROCESSING_STATUS_TRANSITION',
      message: `Cannot transition processing status from ${from ?? 'null'} to ${to}`,
    });
  }
}
