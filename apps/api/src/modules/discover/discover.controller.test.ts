import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { IS_PUBLIC_KEY } from '../auth/public.decorator';
import { OPTIONAL_AUTH_KEY } from '../auth/optional-auth.decorator';
import { DiscoverController } from './discover.controller';
import type { DiscoverService } from './discover.service';

describe('DiscoverController', () => {
  it('allows anonymous feed browsing but protects every save operation without a verified-email guard', () => {
    for (const method of ['feed', 'homeRecommendations'] as const) {
      expect(Reflect.getMetadata(IS_PUBLIC_KEY, DiscoverController.prototype[method])).toBe(true);
      expect(Reflect.getMetadata(OPTIONAL_AUTH_KEY, DiscoverController.prototype[method])).toBe(
        true,
      );
    }
    for (const method of ['saved', 'like', 'unlike', 'watch', 'unwatch'] as const) {
      expect(
        Reflect.getMetadata(IS_PUBLIC_KEY, DiscoverController.prototype[method]),
      ).toBeUndefined();
      expect(
        Reflect.getMetadata('__guards__', DiscoverController.prototype[method]),
      ).toBeUndefined();
    }
  });
  it('takes ownership from the authenticated user, not input', () => {
    const save = vi.fn();
    const controller = new DiscoverController({ save } as unknown as DiscoverService);
    const user = {
      id: 'usr_a',
      email: 'a@example.com',
      emailVerified: false,
      displayName: 'A',
      isAdmin: false,
    };
    controller.like(user, 'lst_a');
    controller.unwatch(user, 'lst_a');
    expect(save).toHaveBeenCalledWith('usr_a', 'lst_a', 'like', true);
    expect(save).toHaveBeenCalledWith('usr_a', 'lst_a', 'watch', false);
  });
});
