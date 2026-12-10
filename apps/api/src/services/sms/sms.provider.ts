import type { OtpChallengePurpose } from '@craftsure/shared-types';
import { env } from '../../config/env';

export interface SmsOtpSendInput {
  readonly phone: string;
  readonly code: string;
  readonly purpose: OtpChallengePurpose;
  readonly expiresInMinutes: number;
}

export interface SmsDeliveryResult {
  readonly delivered: boolean;
  readonly provider: string;
  readonly messageId?: string;
  readonly errorCode?: string;
  readonly errorMessage?: string;
}

export interface SmsProvider {
  readonly name: string;
  sendOtp(input: SmsOtpSendInput): Promise<SmsDeliveryResult>;
}

/**
 * Fail-closed SMS provider used when no SMS gateway is configured.
 * Never pretends an OTP was delivered and never logs OTP codes or phone numbers.
 */
export class UnconfiguredSmsProvider implements SmsProvider {
  public readonly name = 'unconfigured';

  public async sendOtp(): Promise<SmsDeliveryResult> {
    return {
      delivered: false,
      provider: this.name,
      errorCode: 'SMS_PROVIDER_NOT_CONFIGURED',
      errorMessage: 'SMS delivery provider is not configured.',
    };
  }
}

export interface SmsProviderConfig {
  readonly provider?: string | undefined;
  readonly apiKey?: string | undefined;
  readonly senderId?: string | undefined;
  readonly templateId?: string | undefined;
}

/**
 * Selects the configured server-side SMS provider from environment variables.
 * Never hardcodes credentials and never falls back to a fake delivery provider.
 */
export function createSmsProviderFromEnv(config?: SmsProviderConfig): SmsProvider {
  const providerName = (config?.provider ?? process.env['SMS_PROVIDER'] ?? env.SMS_PROVIDER)
    .trim()
    .toLowerCase();
  const apiKey = (
    config?.apiKey ??
    process.env['SMS_PROVIDER_API_KEY'] ??
    env.SMS_PROVIDER_API_KEY
  ).trim();

  if (!providerName || !apiKey) {
    return new UnconfiguredSmsProvider();
  }

  // Real paid SMS provider adapters will be wired here in a dedicated provider phase.
  // Until a concrete provider adapter is registered, fail closed without fake delivery.
  return new UnconfiguredSmsProvider();
}
