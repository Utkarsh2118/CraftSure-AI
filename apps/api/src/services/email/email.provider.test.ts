import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  MAX_EMAIL_LENGTH,
  RESEND_API_ENDPOINT,
  RESEND_DEFAULT_TIMEOUT_MS,
  ResendEmailProvider,
  UnconfiguredEmailProvider,
  buildOtpEmailTemplate,
  createEmailProviderFromEnv,
} from './email.provider';

describe('Resend Email Provider', () => {
  const validApiKey = 're_test_1234567890abcdef';
  const validFromEmail = 'CraftSure AI <noreply@craftsure.in>';

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fails closed when UnconfiguredEmailProvider is invoked', async () => {
    const provider = new UnconfiguredEmailProvider();
    const result = await provider.sendOtp();

    expect(result).toEqual({
      delivered: false,
      provider: 'unconfigured',
      errorCode: 'EMAIL_PROVIDER_NOT_CONFIGURED',
      errorMessage: 'Email delivery provider is not configured.',
    });
  });

  it('returns UnconfiguredEmailProvider when configuration is missing or invalid', () => {
    expect(createEmailProviderFromEnv({ apiKey: '', fromEmail: '' })).toBeInstanceOf(
      UnconfiguredEmailProvider,
    );

    expect(
      createEmailProviderFromEnv({ apiKey: validApiKey, fromEmail: '' }),
    ).toBeInstanceOf(UnconfiguredEmailProvider);

    expect(
      createEmailProviderFromEnv({ apiKey: 'not-a-resend-key', fromEmail: validFromEmail }),
    ).toBeInstanceOf(UnconfiguredEmailProvider);

    expect(
      createEmailProviderFromEnv({ apiKey: 're_has space_12345', fromEmail: validFromEmail }),
    ).toBeInstanceOf(UnconfiguredEmailProvider);

    expect(
      createEmailProviderFromEnv({ apiKey: validApiKey, fromEmail: 'invalid-from-email' }),
    ).toBeInstanceOf(UnconfiguredEmailProvider);

    expect(
      createEmailProviderFromEnv({
        apiKey: validApiKey,
        fromEmail: 'CraftSure <noreply@craftsure.in>\r\nBcc: evil@attacker.com',
      }),
    ).toBeInstanceOf(UnconfiguredEmailProvider);

    expect(
      createEmailProviderFromEnv({
        apiKey: validApiKey,
        fromEmail: validFromEmail,
        endpoint: 'http://api.resend.com/emails',
      }),
    ).toBeInstanceOf(UnconfiguredEmailProvider);

    expect(
      createEmailProviderFromEnv({
        apiKey: validApiKey,
        fromEmail: validFromEmail,
        timeoutMs: 0,
      }),
    ).toBeInstanceOf(UnconfiguredEmailProvider);
  });

  it('creates ResendEmailProvider when valid configuration is provided', () => {
    const provider = createEmailProviderFromEnv({
      apiKey: validApiKey,
      fromEmail: validFromEmail,
    });
    expect(provider).toBeInstanceOf(ResendEmailProvider);
    expect(RESEND_DEFAULT_TIMEOUT_MS).toBe(10_000);
  });

  it('fails closed in ResendEmailProvider if constructed with non-HTTPS endpoint or invalid config', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const provider = new ResendEmailProvider({
      apiKey: validApiKey,
      fromEmail: validFromEmail,
      endpoint: 'http://api.resend.com/emails',
    });

    const result = await provider.sendOtp({
      email: 'buyer@example.com',
      code: '123456',
      purpose: 'buyer_registration',
      expiresInMinutes: 5,
    });

    expect(result).toEqual({
      delivered: false,
      provider: 'resend',
      errorCode: 'EMAIL_PROVIDER_NOT_CONFIGURED',
      errorMessage: 'Email delivery provider is not configured.',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects invalid recipient emails without calling Resend API', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const provider = new ResendEmailProvider({
      apiKey: validApiKey,
      fromEmail: validFromEmail,
    });

    const invalidRecipients = [
      '',
      'not-an-email',
      'buyer@localhost',
      'buyer@example.com\r\nBcc: attacker@evil.com',
      `${'a'.repeat(MAX_EMAIL_LENGTH)}@example.com`,
    ];

    for (const email of invalidRecipients) {
      const result = await provider.sendOtp({
        email,
        code: '123456',
        purpose: 'buyer_registration',
        expiresInMinutes: 5,
      });

      expect(result).toEqual({
        delivered: false,
        provider: 'resend',
        errorCode: 'INVALID_RECIPIENT_EMAIL',
        errorMessage: 'Invalid recipient email address.',
      });
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('delivers OTP via Resend HTTPS API with CraftSure AI template and no console logging', async () => {
    const logSpies = [
      vi.spyOn(console, 'log').mockImplementation(() => undefined),
      vi.spyOn(console, 'info').mockImplementation(() => undefined),
      vi.spyOn(console, 'warn').mockImplementation(() => undefined),
      vi.spyOn(console, 'error').mockImplementation(() => undefined),
      vi.spyOn(console, 'debug').mockImplementation(() => undefined),
    ];

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 'email_1234567890' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const provider = new ResendEmailProvider({
      apiKey: validApiKey,
      fromEmail: validFromEmail,
    });

    const result = await provider.sendOtp({
      email: '  Buyer.Name@Example.COM  ',
      code: '654321',
      purpose: 'checkout_verification',
      expiresInMinutes: 5,
    });

    expect(result).toEqual({
      delivered: true,
      provider: 'resend',
      messageId: 'email_1234567890',
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe(RESEND_API_ENDPOINT);
    expect(init?.method).toBe('POST');

    const headers = init?.headers as Record<string, string>;
    expect(headers['Authorization']).toBe(`Bearer ${validApiKey}`);
    expect(headers['Content-Type']).toBe('application/json');

    const body = JSON.parse(String(init?.body)) as {
      from: string;
      to: string[];
      subject: string;
      html: string;
      text: string;
    };
    expect(body.from).toBe(validFromEmail);
    expect(body.to).toEqual(['buyer.name@example.com']);
    expect(body.subject).toContain('CraftSure AI');
    expect(body.subject).toContain('Checkout Verification');
    expect(body.html).toContain('CraftSure AI');
    expect(body.html).toContain('654321');
    expect(body.html).toContain('5 minutes');
    expect(body.text).toContain('654321');

    for (const spy of logSpies) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it('sanitizes non-2xx provider responses and never logs raw responses or secrets', async () => {
    const logSpies = [
      vi.spyOn(console, 'log').mockImplementation(() => undefined),
      vi.spyOn(console, 'warn').mockImplementation(() => undefined),
      vi.spyOn(console, 'error').mockImplementation(() => undefined),
    ];

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          statusCode: 403,
          name: 'validation_error',
          message: 'Internal Resend error: API key re_secret_xyz domain not verified for buyer@example.com',
        }),
        {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    );

    const provider = new ResendEmailProvider({
      apiKey: validApiKey,
      fromEmail: validFromEmail,
    });

    const result = await provider.sendOtp({
      email: 'buyer@example.com',
      code: '123456',
      purpose: 'buyer_registration',
      expiresInMinutes: 5,
    });

    expect(result).toEqual({
      delivered: false,
      provider: 'resend',
      errorCode: 'EMAIL_DELIVERY_FAILED',
      errorMessage: 'Failed to deliver verification code via email.',
    });
    expect(result.errorMessage).not.toContain('validation_error');
    expect(result.errorMessage).not.toContain('re_');
    expect(result.errorMessage).not.toContain('buyer@example.com');

    for (const spy of logSpies) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it('maps request timeouts to EMAIL_DELIVERY_TIMEOUT safely', async () => {
    const abortErr = new Error('The operation was aborted');
    abortErr.name = 'AbortError';
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(abortErr);

    const provider = new ResendEmailProvider({
      apiKey: validApiKey,
      fromEmail: validFromEmail,
      timeoutMs: 50,
    });

    const result = await provider.sendOtp({
      email: 'buyer@example.com',
      code: '123456',
      purpose: 'buyer_registration',
      expiresInMinutes: 5,
    });

    expect(result).toEqual({
      delivered: false,
      provider: 'resend',
      errorCode: 'EMAIL_DELIVERY_TIMEOUT',
      errorMessage: 'Failed to deliver verification code via email.',
    });
  });

  it('aborts hanging fetch requests when timeoutMs elapses', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }),
    );

    const provider = new ResendEmailProvider({
      apiKey: validApiKey,
      fromEmail: validFromEmail,
      timeoutMs: 20,
    });

    const result = await provider.sendOtp({
      email: 'buyer@example.com',
      code: '123456',
      purpose: 'buyer_registration',
      expiresInMinutes: 5,
    });

    expect(result.delivered).toBe(false);
    expect(result.errorCode).toBe('EMAIL_DELIVERY_TIMEOUT');
  });

  it('builds distinct CraftSure AI templates for registration and checkout verification', () => {
    const reg = buildOtpEmailTemplate({
      code: '112233',
      purpose: 'buyer_registration',
      expiresInMinutes: 5,
    });
    expect(reg.subject).toContain('Buyer Registration');
    expect(reg.html).toContain('112233');
    expect(reg.text).toContain('complete your CraftSure AI buyer registration');

    const checkout = buildOtpEmailTemplate({
      code: '445566',
      purpose: 'checkout_verification',
      expiresInMinutes: 5,
    });
    expect(checkout.subject).toContain('Checkout Verification');
    expect(checkout.html).toContain('445566');
    expect(checkout.text).toContain('confirm your CraftSure AI order checkout');
  });
});
