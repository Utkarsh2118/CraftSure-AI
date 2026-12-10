import { describe, it, expect } from 'vitest';
import {
  UnconfiguredSmsProvider,
  createSmsProviderFromEnv,
} from './sms.provider';

describe('SMS Provider Abstraction', () => {
  it('fails closed when UnconfiguredSmsProvider is invoked', async () => {
    const provider = new UnconfiguredSmsProvider();
    const result = await provider.sendOtp();

    expect(result.delivered).toBe(false);
    expect(result.provider).toBe('unconfigured');
    expect(result.errorCode).toBe('SMS_PROVIDER_NOT_CONFIGURED');
  });

  it('returns UnconfiguredSmsProvider when env config is missing or unimplemented', () => {
    const missing = createSmsProviderFromEnv({ provider: '', apiKey: '' });
    expect(missing).toBeInstanceOf(UnconfiguredSmsProvider);

    const partial = createSmsProviderFromEnv({ provider: 'msg91', apiKey: '' });
    expect(partial).toBeInstanceOf(UnconfiguredSmsProvider);

    const unknown = createSmsProviderFromEnv({ provider: 'msg91', apiKey: 'dummy-key' });
    expect(unknown).toBeInstanceOf(UnconfiguredSmsProvider);
  });
});
