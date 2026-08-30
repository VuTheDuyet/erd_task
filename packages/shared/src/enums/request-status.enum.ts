// Mirrors the `RequestStatus` enum in prisma/schema.prisma.
export enum RequestStatus {
  DRAFT = 'DRAFT',
  SUBMITTED = 'SUBMITTED',
  CANCELLED = 'CANCELLED',
  CLOSED = 'CLOSED',
}

// Mirrors the `ProcessingStatus` enum in prisma/schema.prisma.
export enum ProcessingStatus {
  NOT_RECEIVED = 'NOT_RECEIVED',
  RECEIVED = 'RECEIVED',
  IN_PROGRESS = 'IN_PROGRESS',
  WAITING_FOR_CLIENT = 'WAITING_FOR_CLIENT',
  COMPLETED = 'COMPLETED',
  CANCELLED_BY_HANDLER = 'CANCELLED_BY_HANDLER',
}
