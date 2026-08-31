import { ConfigService } from '@nestjs/config';

const mockSendMail = jest.fn();

jest.mock('nodemailer', () => ({
  createTransport: jest.fn().mockImplementation(() => ({ sendMail: mockSendMail })),
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { SmtpEmailService } = require('./smtp-email.service');

function makeConfig(overrides: Record<string, string> = {}): ConfigService {
  const defaults: Record<string, string> = {
    SMTP_HOST: 'smtp.example.com',
    SMTP_PORT: '587',
    SMTP_USER: 'user',
    SMTP_PASS: 'pass',
    EMAIL_FROM: 'no-reply@example.com',
    ...overrides,
  };
  return { get: (key: string) => defaults[key] } as unknown as ConfigService;
}

describe('SmtpEmailService (mocked nodemailer)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the template and sends via the SMTP transport with the configured from address', async () => {
    const service = new SmtpEmailService(makeConfig());
    await service.sendEmail({
      to: 'user@test.local',
      subject: 'Welcome',
      template: 'welcome',
      data: { fullName: 'Eve', email: 'user@test.local' },
    });

    expect(mockSendMail).toHaveBeenCalledTimes(1);
    const call = mockSendMail.mock.calls[0][0];
    expect(call.from).toBe('no-reply@example.com');
    expect(call.to).toBe('user@test.local');
    expect(call.subject).toBe('Welcome');
    expect(call.html).toContain('Eve');
  });
});
