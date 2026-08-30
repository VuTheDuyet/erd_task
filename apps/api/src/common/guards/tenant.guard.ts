import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { UserRole } from '@erd-task/shared';
import { AuthenticatedUser } from '../types/authenticated-user';

// Step 3 of the pipeline: Tenant membership. Only resolvable at the guard
// layer when the target tenant is directly named in the route (a
// :companyId path param, e.g. SUPER_ADMIN inspecting one specific
// company). Routes without that param pass through here and are enforced
// instead by the Prisma tenant middleware (layer 2) and the explicit
// service-layer check (layer 3) — see docs/AUTH_RBAC_TENANT_STRATEGY.md §4.
//
// A :companyId param that simply doesn't match the caller's own company is
// a same-tenant-caller-wrong-target situation, not a cross-tenant ID guess,
// so this rejects with 403 rather than 404 (§6).
@Injectable()
export class TenantGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const companyIdParam: string | undefined = request.params?.companyId;
    if (!companyIdParam) return true;

    const user = request.user as AuthenticatedUser;
    if (user.role === UserRole.SUPER_ADMIN) return true;

    if (user.companyId !== companyIdParam) {
      throw new ForbiddenException('You do not have access to this company');
    }
    return true;
  }
}
