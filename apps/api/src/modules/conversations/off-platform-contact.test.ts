import { describe, expect, it } from 'vitest';
import { detectOffPlatformContact } from './off-platform-contact';

describe('detectOffPlatformContact', () => {
  it.each(['07700 900123', '+44 (0)7700 900123', '(020) 7946 0123'])('recognizes %s', (phone) => {
    expect(detectOffPlatformContact(`Call ${phone}`)).toMatchObject({ phoneCount: 1 });
  });

  it('recognizes email addresses and known platform terms', () => {
    expect(detectOffPlatformContact('Email seller@example.com or use Telegram')).toMatchObject({
      emailCount: 1,
      platforms: ['telegram'],
    });
  });

  it('ignores normal messages with mileage, prices, and short numbers', () => {
    expect(detectOffPlatformContact('Is 12,000 miles correct? Would you take £12,500?')).toBeNull();
  });
});
