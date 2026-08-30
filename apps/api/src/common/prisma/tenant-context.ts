// Shape of the per-request store kept in AsyncLocalStorage via nestjs-cls.
// Populated by JwtAuthGuard right after it verifies the token; read by the
// Prisma tenant middleware and available anywhere in the request via
// ClsService.get(...).
export interface TenantContextStore {
  userId: string;
  role: string;
  companyId: string | null;
  // true only for SUPER_ADMIN — the one deliberate bypass of the
  // auto-injected companyId filter, documented in
  // docs/AUTH_RBAC_TENANT_STRATEGY.md §4.
  bypassTenantFilter: boolean;
}

export const TENANT_CONTEXT_KEY = 'tenantContext';
