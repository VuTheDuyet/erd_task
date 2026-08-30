import { UserRole } from '@erd-task/shared';
import { AuthenticatedUser } from '../common/types/authenticated-user';

export interface RequestWithAssignments {
  requesterId: string;
  assignments: { userId: string; unassignedAt: Date | null }[];
}

// Shared by MessagesService and FilesService: who may write into a
// request's conversation (send a message, attach a file) — the requester,
// the current active main assignee, or an admin. Matches the master
// spec's participant list (§8: requester, assignee, Company Admin, Super
// Admin) — a DEPARTMENT_MEMBER who can merely *see* the request via
// department visibility (docs/DATABASE_DESIGN.md / Phase 3 RBAC) is not
// automatically a participant.
export function canParticipateInRequest(
  actor: AuthenticatedUser,
  request: RequestWithAssignments,
): boolean {
  if (actor.role === UserRole.SUPER_ADMIN || actor.role === UserRole.COMPANY_ADMIN) return true;
  if (request.requesterId === actor.id) return true;
  return request.assignments.some((a) => a.userId === actor.id && a.unassignedAt === null);
}
