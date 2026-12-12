import type { OtpChallengePurpose } from '@craftsure/shared-types';
import { env } from '../../config/env';

export const RESEND_API_ENDPOINT = 'https://api.resend.com/emails';
export const RESEND_DEFAULT_TIMEOUT_MS = 10_000;
export const MAX_EMAIL_LENGTH = 254;

const EMAIL_ADDRESS_REGEX =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const DISPLAY_NAME_EMAIL_REGEX = /^[^<>\r\n]+<([^<>\r\n]+)>$/;
const RESEND_API_KEY_REGEX = /^re_[A-Za-z0-9_-]{8,}$/;
const SIX_DIGIT_CODE_REGEX = /^\d{6}$/;

export interface EmailOtpSendInput {
  readonly email: string;
  readonly code: string;
  readonly purpose: OtpChallengePurpose;
  readonly expiresInMinutes: number;
}

export interface EmailDeliveryResult {
  readonly delivered: boolean;
  readonly provider: string;
  readonly messageId?: string;
  readonly errorCode?: string;
  readonly errorMessage?: string;
}

export interface EmailProvider {
  readonly name: string;
  sendOtp(input: EmailOtpSendInput): Promise<EmailDeliveryResult>;
}

/**
 * Validates and normalizes a plain email address (lowercase, trimmed, <= 254 chars).
 * Returns null if invalid.
 */
export function parseValidEmailAddress(rawEmail: string): string | null {
  if (typeof rawEmail !== 'string' || /[\r\n]/.test(rawEmail)) {
    return null;
  }
  const normalized = rawEmail.trim().toLowerCase();
  if (!normalized || normalized.length > MAX_EMAIL_LENGTH) {
    return null;
  }
  if (!EMAIL_ADDRESS_REGEX.test(normalized)) {
    return null;
  }
  return normalized;
}

/**
 * Validates a sender header value (`user@domain.com` or `Display Name <user@domain.com>`).
 */
export function isValidFromEmail(rawFromEmail: string): boolean {
  if (typeof rawFromEmail !== 'string' || /[\r\n]/.test(rawFromEmail)) {
    return false;
  }
  const trimmed = rawFromEmail.trim();
  if (!trimmed) {
    return false;
  }
  const displayMatch = DISPLAY_NAME_EMAIL_REGEX.exec(trimmed);
  const addressPart = displayMatch ? displayMatch[1] : trimmed;
  return parseValidEmailAddress(addressPart ?? '') !== null;
}

function isValidResendApiKey(rawKey: string): boolean {
  if (typeof rawKey !== 'string' || /[\s\r\n\t]/.test(rawKey)) {
    return false;
  }
  return RESEND_API_KEY_REGEX.test(rawKey.trim());
}

function isHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildOtpEmailTemplate(input: {
  readonly code: string;
  readonly purpose: OtpChallengePurpose;
  readonly expiresInMinutes: number;
}): { readonly subject: string; readonly html: string; readonly text: string } {
  const isCheckout = input.purpose === 'checkout_verification';
  const purposeTitle = isCheckout ? 'Checkout Verification' : 'Buyer Registration';
  const purposeAction = isCheckout
    ? 'confirm your CraftSure AI order checkout'
    : 'complete your CraftSure AI buyer registration';
  const minutes = Math.max(1, Math.floor(input.expiresInMinutes));
  const safeCode = escapeHtml(input.code);

  const subject = `CraftSure AI — Your ${purposeTitle} Code`;
  const text = [
    `CraftSure AI — ${purposeTitle}`,
    '',
    `Use the following verification code to ${purposeAction}:`,
    '',
    `${input.code}`,
    '',
    `This code is valid for ${minutes} minute${minutes === 1 ? '' : 's'}.`,
    'For your security, do not share this code with anyone. CraftSure AI will never ask you for this code.',
    '',
    'If you did not request this code, you can safely ignore this email.',
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f8f6f2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f2937;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
            <tr>
              <td style="background-color:#1c1917;padding:24px 32px;">
                <p style="margin:0;font-size:18px;font-weight:700;letter-spacing:0.4px;color:#fafaf9;">CraftSure AI</p>
                <p style="margin:4px 0 0;font-size:12px;color:#d6d3d1;">Authentic GI Craft Verification</p>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;">
                <h1 style="margin:0 0 12px;font-size:20px;font-weight:600;color:#111827;">${escapeHtml(purposeTitle)}</h1>
                <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#4b5563;">
                  Use the one-time verification code below to ${escapeHtml(purposeAction)}.
                </p>
                <div style="margin:0 0 24px;padding:18px 24px;background-color:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;text-align:center;">
                  <span style="font-family:'Courier New',Courier,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:#111827;">${safeCode}</span>
                </div>
                <p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#4b5563;">
                  This code expires in <strong>${minutes} minute${minutes === 1 ? '' : 's'}</strong>.
                </p>
                <p style="margin:0;font-size:13px;line-height:1.5;color:#6b7280;">
                  Never share this code with anyone. CraftSure AI will never call or message you to ask for your verification code. If you did not request this code, you can safely ignore this email.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px;background-color:#f9fafb;border-top:1px solid #e5e7eb;">
                <p style="margin:0;font-size:12px;color:#9ca3af;">
                  This is an automated security email from CraftSure AI. Please do not reply.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return { subject, html, text };
}

/**
 * Fail-closed email provider used when Resend configuration is missing or invalid.
 * Never pretends an OTP was delivered and never logs OTPs, keys, or email addresses.
 */
export class UnconfiguredEmailProvider implements EmailProvider {
  public readonly name = 'unconfigured';

  public async sendOtp(): Promise<EmailDeliveryResult> {
    return {
      delivered: false,
      provider: this.name,
      errorCode: 'EMAIL_PROVIDER_NOT_CONFIGURED',
      errorMessage: 'Email delivery provider is not configured.',
    };
  }
}

export interface ResendEmailProviderOptions {
  readonly apiKey: string;
  readonly fromEmail: string;
  readonly timeoutMs?: number | undefined;
  readonly endpoint?: string | undefined;
}

/**
 * Resend transactional email adapter (HTTPS only, server-side API key, 10s timeout).
 * Never logs OTPs, API keys, recipient emails, or raw provider responses.
 */
export class ResendEmailProvider implements EmailProvider {
  public readonly name = 'resend';
  private readonly apiKey: string;
  private readonly fromEmail: string;
  private readonly timeoutMs: number;
  private readonly endpoint: string;

  constructor(options: ResendEmailProviderOptions) {
    this.apiKey = options.apiKey.trim();
    this.fromEmail = options.fromEmail.trim();
    this.timeoutMs = options.timeoutMs ?? RESEND_DEFAULT_TIMEOUT_MS;
    this.endpoint = (options.endpoint ?? RESEND_API_ENDPOINT).trim();
  }

  public async sendOtp(input: EmailOtpSendInput): Promise<EmailDeliveryResult> {
    if (
      !isValidResendApiKey(this.apiKey) ||
      !isValidFromEmail(this.fromEmail) ||
      !isHttpsUrl(this.endpoint) ||
      !Number.isFinite(this.timeoutMs) ||
      this.timeoutMs <= 0
    ) {
      return {
        delivered: false,
        provider: this.name,
        errorCode: 'EMAIL_PROVIDER_NOT_CONFIGURED',
        errorMessage: 'Email delivery provider is not configured.',
      };
    }

    const recipientEmail = parseValidEmailAddress(input.email);
    if (!recipientEmail) {
      return {
        delivered: false,
        provider: this.name,
        errorCode: 'INVALID_RECIPIENT_EMAIL',
        errorMessage: 'Invalid recipient email address.',
      };
    }

    if (!SIX_DIGIT_CODE_REGEX.test(input.code)) {
      return {
        delivered: false,
        provider: this.name,
        errorCode: 'INVALID_OTP_CODE',
        errorMessage: 'Invalid verification code.',
      };
    }

    const template = buildOtpEmailTemplate({
      code: input.code,
      purpose: input.purpose,
      expiresInMinutes: input.expiresInMinutes,
    });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await fetch(this.endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: this.fromEmail,
          to: [recipientEmail],
          subject: template.subject,
          html: template.html,
          text: template.text,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        return {
          delivered: false,
          provider: this.name,
          errorCode: 'EMAIL_DELIVERY_FAILED',
          errorMessage: 'Failed to deliver verification code via email.',
        };
      }

      const data = (await response.json().catch(() => ({}))) as { id?: unknown };
      return {
        delivered: true,
        provider: this.name,
        ...(typeof data.id === 'string' ? { messageId: data.id } : {}),
      };
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      return {
        delivered: false,
        provider: this.name,
        errorCode: isTimeout ? 'EMAIL_DELIVERY_TIMEOUT' : 'EMAIL_DELIVERY_FAILED',
        errorMessage: 'Failed to deliver verification code via email.',
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}

export interface EmailProviderConfig {
  readonly apiKey?: string | undefined;
  readonly fromEmail?: string | undefined;
  readonly timeoutMs?: number | undefined;
  readonly endpoint?: string | undefined;
}

/**
 * Selects the configured server-side email provider from environment variables.
 * Fails closed when credentials or sender configuration are missing or invalid.
 */
export function createEmailProviderFromEnv(config?: EmailProviderConfig): EmailProvider {
  const apiKey = (config?.apiKey ?? process.env['RESEND_API_KEY'] ?? env.RESEND_API_KEY).trim();
  const fromEmail = (
    config?.fromEmail ??
    process.env['OTP_FROM_EMAIL'] ??
    env.OTP_FROM_EMAIL
  ).trim();
  const endpoint = (config?.endpoint ?? RESEND_API_ENDPOINT).trim();
  const timeoutMs = config?.timeoutMs ?? RESEND_DEFAULT_TIMEOUT_MS;

  if (
    !isValidResendApiKey(apiKey) ||
    !isValidFromEmail(fromEmail) ||
    !isHttpsUrl(endpoint) ||
    !Number.isFinite(timeoutMs) ||
    timeoutMs <= 0
  ) {
    return new UnconfiguredEmailProvider();
  }

  return new ResendEmailProvider({
    apiKey,
    fromEmail,
    timeoutMs,
    endpoint,
  });
}
