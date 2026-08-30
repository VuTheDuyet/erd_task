import { CanActivate, ExecutionContext, Injectable, NotFoundException } from '@nestjs/common';
import { UserRole } from '@erd-task/shared';
import { AuthenticatedUser } from '../types/authenticated-user';

// Step 3 of the pipeline: Tenant membership. Only resolvable at the guard
// layer when the target tenant is directly named in the route (a
// :companyId path param, e.g. SUPER_ADMIN inspecting one specific
// company). Routes without that param pass through here and are enforced
// instead by the Prisma tenant middleware (layer 2) and the explicit
// service-layer check (layer 3) — see docs/AUTH_RBAC_TENANT_STRATEGY.md §4.
//
// A :companyId param that doesn't match the caller's own company is
// cross-tenant access by definition — §6 is unconditional on this: it
// rejects with 404, never 403, so a non-member can't use the response
// code to confirm the company id exists.
@Injectable()
export class TenantGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const companyIdParam: string | undefined = request.params?.companyId;
    if (!companyIdParam) return true;

    const user = request.user as AuthenticatedUser;
    if (user.role === UserRole.SUPER_ADMIN) return true;

    if (user.companyId !== companyIdParam) {
      throw new NotFoundException({ code: 'COMPANY_NOT_FOUND', message: 'Company not found' });
    }
    return true;
  }
}
