import { SetMetadata } from '@nestjs/common';
import { UserRole } from '@erd-task/shared';

export const ROLES_KEY = 'roles';

// No @Roles(...) on a handler means RolesGuard lets any authenticated role
// through — role restriction is opt-in per route, never implicit.
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
