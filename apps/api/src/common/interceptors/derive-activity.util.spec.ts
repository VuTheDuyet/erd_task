import { deriveActivity } from './derive-activity.util';

describe('deriveActivity', () => {
  it('returns null for GET (not logged)', () => {
    expect(deriveActivity('GET', '/requests')).toBeNull();
  });

  it('maps a plain POST create', () => {
    expect(deriveActivity('POST', '/requests')).toEqual({
      action: 'CREATE',
      entityType: 'REQUEST',
      entityId: null,
    });
  });

  it('maps a PATCH update with an id', () => {
    const result = deriveActivity('PATCH', '/users/11111111-1111-4111-8111-111111111111');
    expect(result).toEqual({
      action: 'UPDATE',
      entityType: 'USER',
      entityId: '11111111-1111-4111-8111-111111111111',
    });
  });

  it('maps a DELETE with an id', () => {
    const result = deriveActivity('DELETE', '/messages/22222222-2222-4222-8222-222222222222');
    expect(result).toEqual({
      action: 'DELETE',
      entityType: 'MESSAGE',
      entityId: '22222222-2222-4222-8222-222222222222',
    });
  });

  it('picks up a specific sub-action instead of the generic method mapping', () => {
    const result = deriveActivity('POST', '/requests/33333333-3333-4333-8333-333333333333/submit');
    expect(result).toEqual({
      action: 'SUBMIT',
      entityType: 'REQUEST',
      entityId: '33333333-3333-4333-8333-333333333333',
    });
  });

  it('maps login to AUTH_SESSION/LOGIN', () => {
    expect(deriveActivity('POST', '/auth/login')).toEqual({
      action: 'LOGIN',
      entityType: 'AUTH_SESSION',
      entityId: null,
    });
  });

  it('maps mark-all-read without an id', () => {
    expect(deriveActivity('POST', '/notifications/mark-all-read')).toEqual({
      action: 'MARK_ALL_READ',
      entityType: 'NOTIFICATION',
      entityId: null,
    });
  });

  it('handles a trailing query string', () => {
    expect(deriveActivity('POST', '/requests?foo=bar')).toEqual({
      action: 'CREATE',
      entityType: 'REQUEST',
      entityId: null,
    });
  });

  it('returns null for an empty path', () => {
    expect(deriveActivity('POST', '/')).toBeNull();
  });
});
