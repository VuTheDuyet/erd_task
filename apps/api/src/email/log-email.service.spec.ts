import { LogEmailService } from './log-email.service';

describe('LogEmailService', () => {
  it('renders the real template and records the sent email', async () => {
    const service = new LogEmailService();
    await service.sendEmail({
      to: 'user@test.local',
      subject: 'Welcome',
      template: 'welcome',
      data: { fullName: 'Dana', email: 'user@test.local' },
    });

    expect(service.sentEmails).toHaveLength(1);
    expect(service.sentEmails[0]?.to).toBe('user@test.local');
    expect(service.sentEmails[0]?.html).toContain('Dana');
  });

  it('clear() empties the recorded emails', async () => {
    const service = new LogEmailService();
    await service.sendEmail({ to: 'a@b.com', subject: 'x', template: 'welcome', data: { fullName: 'A', email: 'a@b.com' } });
    service.clear();
    expect(service.sentEmails).toHaveLength(0);
  });
});
