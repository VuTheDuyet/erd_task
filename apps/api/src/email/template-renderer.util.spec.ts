import { renderEmailTemplate } from './template-renderer.util';

describe('renderEmailTemplate', () => {
  it('renders the welcome template with interpolated data', () => {
    const html = renderEmailTemplate('welcome', { fullName: 'Ada Lovelace', email: 'ada@test.local' });
    expect(html).toContain('Ada Lovelace');
    expect(html).toContain('ada@test.local');
  });

  it('renders the request-submitted template', () => {
    const html = renderEmailTemplate('request-submitted', {
      requesterName: 'Bob',
      departmentName: 'IT Support',
      requestTitle: 'Printer is broken',
      requestId: 'abc-123',
    });
    expect(html).toContain('Bob');
    expect(html).toContain('IT Support');
    expect(html).toContain('Printer is broken');
    expect(html).toContain('abc-123');
  });

  it('renders the new-message template', () => {
    const html = renderEmailTemplate('new-message', {
      senderName: 'Carol',
      requestTitle: 'VPN access',
      requestId: 'xyz-789',
      contentPreview: 'Please check this ASAP',
    });
    expect(html).toContain('Carol');
    expect(html).toContain('Please check this ASAP');
  });

  it('throws for a template file that does not exist', () => {
    expect(() => renderEmailTemplate('does-not-exist' as never, {})).toThrow();
  });
});
