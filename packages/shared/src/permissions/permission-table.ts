import { UserRole } from '../enums/user-role.enum';

// Phase 2 action set. Extended in later phases (requests, messages, files, ...)
// as those modules land — this file is the single source both apps/api and
// apps/web read from, so the RBAC matrix never drifts between them.
export type PermissionAction =
  | 'company:manage' // create/edit/disable companies, set seat limits
  | 'department:manage' // create/edit/delete departments in own company
  | 'user:manage' // create/edit users in own company
  | 'user:manage:any-company'; // Super Admin managing users in any company

const PERMISSION_TABLE: Record<UserRole, ReadonlySet<PermissionAction>> = {
  [UserRole.SUPER_ADMIN]: new Set<PermissionAction>([
    'company:manage',
    'department:manage',
    'user:manage',
    'user:manage:any-company',
  ]),
  [UserRole.COMPANY_ADMIN]: new Set<PermissionAction>(['department:manage', 'user:manage']),
  [UserRole.DEPARTMENT_MEMBER]: new Set<PermissionAction>([]),
  [UserRole.VIEWER]: new Set<PermissionAction>([]),
};

// Frontend-only convenience (hide/disable UI). The real enforcement is the
// backend guard/service chain in apps/api — this must never be trusted as
// the security boundary.
export function can(role: UserRole, action: PermissionAction): boolean {
  return PERMISSION_TABLE[role].has(action);
}
