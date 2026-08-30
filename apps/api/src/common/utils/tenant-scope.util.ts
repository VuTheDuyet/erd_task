import { BadRequestException } from '@nestjs/common';
import { UserRole } from '@erd-task/shared';
import { AuthenticatedUser } from '../types/authenticated-user';

// Resolves which company a write should target. COMPANY_ADMIN (and any
// non-super-admin) is always pinned to their own JWT-derived companyId —
// a client-supplied companyId is never trusted for them, per
// docs/AUTH_RBAC_TENANT_STRATEGY.md. SUPER_ADMIN must name a target
// company explicitly, since they aren't a member of any tenant themselves.
export function resolveActingCompanyId(actor: AuthenticatedUser, explicitCompanyId?: string): string {
  if (actor.role === UserRole.SUPER_ADMIN) {
    if (!explicitCompanyId) {
      throw new BadRequestException({
        code: 'COMPANY_ID_REQUIRED',
        message: 'companyId is required when acting as SUPER_ADMIN',
      });
    }
    return explicitCompanyId;
  }
  // Every non-super-admin role is guaranteed a companyId by JwtAuthGuard's
  // DB reload (see docs/DATABASE_DESIGN.md — company_id is only null for
  // SUPER_ADMIN).
  return actor.companyId as string;
}
