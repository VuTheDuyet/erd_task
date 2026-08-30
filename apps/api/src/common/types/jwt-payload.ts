// Access token payload shape, fixed by docs/AUTH_RBAC_TENANT_STRATEGY.md §1.
// Treated as a cache of identity, not a source of truth — JwtAuthGuard
// re-checks the live DB row on every request.
export interface AccessTokenPayload {
  sub: string;
  role: string;
  companyId: string | null;
  tokenVersion: number;
}
