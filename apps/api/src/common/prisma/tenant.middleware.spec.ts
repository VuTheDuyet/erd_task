import type { ClsService } from 'nestjs-cls';
import { createTenantMiddleware } from './tenant.middleware';
import { TenantContextStore } from './tenant-context';

function makeCls(store: TenantContextStore | undefined): ClsService {
  return { get: jest.fn(() => store) } as unknown as ClsService;
}

describe('createTenantMiddleware', () => {
  it('injects companyId into where for a tenant-scoped model when not bypassing', async () => {
    const cls = makeCls({ userId: 'u1', role: 'COMPANY_ADMIN', companyId: 'company-1', bypassTenantFilter: false });
    const middleware = createTenantMiddleware(cls);
    const next = jest.fn().mockResolvedValue('ok');

    await middleware(
      { model: 'Department', action: 'findMany', args: { where: { name: 'x' } } } as never,
      next,
    );

    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ args: { where: { name: 'x', companyId: 'company-1' } } }),
    );
  });

  it('does not inject when bypassTenantFilter is true (SUPER_ADMIN)', async () => {
    const cls = makeCls({ userId: 'u1', role: 'SUPER_ADMIN', companyId: null, bypassTenantFilter: true });
    const middleware = createTenantMiddleware(cls);
    const next = jest.fn().mockResolvedValue('ok');

    await middleware(
      { model: 'Department', action: 'findMany', args: { where: { name: 'x' } } } as never,
      next,
    );

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ args: { where: { name: 'x' } } }));
  });

  it('does not touch models outside the tenant-scoped list', async () => {
    const cls = makeCls({ userId: 'u1', role: 'COMPANY_ADMIN', companyId: 'company-1', bypassTenantFilter: false });
    const middleware = createTenantMiddleware(cls);
    const next = jest.fn().mockResolvedValue('ok');

    await middleware({ model: 'DepartmentMember', action: 'findMany', args: { where: {} } } as never, next);

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ args: { where: {} } }));
  });

  it('does not touch findUnique even for a tenant-scoped model', async () => {
    const cls = makeCls({ userId: 'u1', role: 'COMPANY_ADMIN', companyId: 'company-1', bypassTenantFilter: false });
    const middleware = createTenantMiddleware(cls);
    const next = jest.fn().mockResolvedValue('ok');

    await middleware({ model: 'Department', action: 'findUnique', args: { where: { id: 'abc' } } } as never, next);

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ args: { where: { id: 'abc' } } }));
  });

  it('does nothing when there is no CLS context (unauthenticated route)', async () => {
    const cls = makeCls(undefined);
    const middleware = createTenantMiddleware(cls);
    const next = jest.fn().mockResolvedValue('ok');

    await middleware({ model: 'Department', action: 'findMany', args: { where: {} } } as never, next);

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ args: { where: {} } }));
  });
});
