import { Prisma } from '@prisma/client';
import { ClsService } from 'nestjs-cls';
import { TENANT_CONTEXT_KEY, TenantContextStore } from './tenant-context';

// Models that carry a direct `companyId` column (see docs/DATABASE_DESIGN.md
// — "vì sao denormalize company_id"). Models reached only through a parent
// (DepartmentMember, RequestAssignment, Message, ...) are out of scope here;
// their tenant check happens via the parent relation in the service layer.
const TENANT_SCOPED_MODELS = new Set([
  'User',
  'Department',
  'Request',
  'File',
  'Notification',
  'ActivityLog',
  'Invitation',
  'CalendarEvent',
]);

// findUnique/findUniqueOrThrow are deliberately excluded: Prisma does not
// allow extra filter fields on a unique lookup, which is exactly why
// AUTH_RBAC_TENANT_STRATEGY.md's anti-IDOR rule requires services to use
// findFirst instead for any tenant-scoped model.
const WHERE_INJECTABLE_ACTIONS = new Set([
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'delete',
  'deleteMany',
]);

// Builds the Prisma $use middleware that auto-injects `companyId` into the
// `where` clause of every query against a tenant-scoped model, reading the
// current tenant from the request-scoped CLS store set by JwtAuthGuard. A
// SUPER_ADMIN request (bypassTenantFilter = true) is passed through
// untouched. This is layer 2 of the 3-layer tenant isolation design in
// docs/AUTH_RBAC_TENANT_STRATEGY.md §4.
export function createTenantMiddleware(cls: ClsService): Prisma.Middleware {
  return async (params, next) => {
    const model = params.model;

    if (model && TENANT_SCOPED_MODELS.has(model) && WHERE_INJECTABLE_ACTIONS.has(params.action)) {
      const ctx = cls.get<TenantContextStore | undefined>(TENANT_CONTEXT_KEY);

      if (ctx && !ctx.bypassTenantFilter && ctx.companyId) {
        params.args = params.args ?? {};
        params.args.where = { ...(params.args.where ?? {}), companyId: ctx.companyId };
      }
    }

    return next(params);
  };
}
