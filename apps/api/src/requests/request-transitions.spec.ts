import { ConflictException } from '@nestjs/common';
import { ProcessingStatus, RequestStatus } from '@prisma/client';
import {
  assertValidProcessingStatusTransition,
  assertValidRequestStatusTransition,
  isTerminalProcessingStatus,
  PROCESSING_STATUS_TRANSITIONS,
  REQUEST_STATUS_TRANSITIONS,
} from './request-transitions';

const ALL_REQUEST_STATUSES = Object.values(RequestStatus);
const ALL_PROCESSING_STATUSES = Object.values(ProcessingStatus);

describe('assertValidRequestStatusTransition', () => {
  it.each(ALL_REQUEST_STATUSES.flatMap((from) => ALL_REQUEST_STATUSES.map((to) => [from, to])))(
    'from %s to %s',
    (from, to) => {
      const allowed = REQUEST_STATUS_TRANSITIONS[from].includes(to);
      if (allowed) {
        expect(() => assertValidRequestStatusTransition(from, to)).not.toThrow();
      } else {
        expect(() => assertValidRequestStatusTransition(from, to)).toThrow(ConflictException);
      }
    },
  );

  it('DRAFT can only move to SUBMITTED or CANCELLED', () => {
    expect(REQUEST_STATUS_TRANSITIONS.DRAFT.sort()).toEqual(
      [RequestStatus.SUBMITTED, RequestStatus.CANCELLED].sort(),
    );
  });

  it('CANCELLED and CLOSED are terminal', () => {
    expect(REQUEST_STATUS_TRANSITIONS.CANCELLED).toEqual([]);
    expect(REQUEST_STATUS_TRANSITIONS.CLOSED).toEqual([]);
  });
});

describe('assertValidProcessingStatusTransition', () => {
  it.each(
    ALL_PROCESSING_STATUSES.flatMap((from) => ALL_PROCESSING_STATUSES.map((to) => [from, to])),
  )('from %s to %s', (from, to) => {
    const allowed = PROCESSING_STATUS_TRANSITIONS[from].includes(to);
    if (allowed) {
      expect(() => assertValidProcessingStatusTransition(from, to)).not.toThrow();
    } else {
      expect(() => assertValidProcessingStatusTransition(from, to)).toThrow(ConflictException);
    }
  });

  it('rejects any transition when the current status is null (still DRAFT)', () => {
    expect(() => assertValidProcessingStatusTransition(null, ProcessingStatus.RECEIVED)).toThrow(
      ConflictException,
    );
  });

  it('COMPLETED and CANCELLED_BY_HANDLER are terminal', () => {
    expect(isTerminalProcessingStatus(ProcessingStatus.COMPLETED)).toBe(true);
    expect(isTerminalProcessingStatus(ProcessingStatus.CANCELLED_BY_HANDLER)).toBe(true);
    expect(isTerminalProcessingStatus(ProcessingStatus.IN_PROGRESS)).toBe(false);
  });
});
