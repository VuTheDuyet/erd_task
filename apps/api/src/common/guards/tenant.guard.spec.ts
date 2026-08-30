import { ExecutionContext, NotFoundException } from '@nestjs/common';
import { UserRole } from '@erd-task/shared';
import { TenantGuard } from './tenant.guard';
import { AuthenticatedUser } from '../types/authenticated-user';

function makeContext(params: Record<string, string>, user: AuthenticatedUser): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ params, user }),
    }),
  } as unknown as ExecutionContext;
}

const companyAdmin: AuthenticatedUser = {
  id: 'u1',
  role: UserRole.COMPANY_ADMIN,
  companyId: 'company-a',
  email: 'a@test.local',
  tokenVersion: 0,
};

const superAdmin: AuthenticatedUser = {
  id: 'u2',
  role: UserRole.SUPER_ADMIN,
  companyId: null,
  email: 'super@test.local',
  tokenVersion: 0,
};

describe('TenantGuard', () => {
  const guard = new TenantGuard();

  it('passes through when the route has no :companyId param', () => {
    expect(guard.canActivate(makeContext({}, companyAdmin))).toBe(true);
  });

  it('passes a non-super-admin whose companyId matches the route param', () => {
    expect(guard.canActivate(makeContext({ companyId: 'company-a' }, companyAdmin))).toBe(true);
  });

  // Regression test for the cross-tenant :companyId hotfix — this must
  // stay 404, never 403 (docs/AUTH_RBAC_TENANT_STRATEGY.md §6): a wrong
  // status here would let a caller distinguish "exists in another tenant"
  // from "doesn't exist at all".
  it('rejects a non-super-admin whose companyId does not match the route param with 404 COMPANY_NOT_FOUND', () => {
    let caught: unknown;
    try {
      guard.canActivate(makeContext({ companyId: 'company-b' }, companyAdmin));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(NotFoundException);
    expect((caught as NotFoundException).getResponse()).toEqual({
      code: 'COMPANY_NOT_FOUND',
      message: 'Company not found',
    });
  });

  it('always passes SUPER_ADMIN regardless of the route param', () => {
    expect(guard.canActivate(makeContext({ companyId: 'company-b' }, superAdmin))).toBe(true);
  });
});
