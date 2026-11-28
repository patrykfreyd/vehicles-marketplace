import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import type Redis from 'ioredis';
import { VehicleDetailController } from './vehicle-detail.controller';
import { VehicleAiThrottleGuard, VEHICLE_AI_RATE_SCRIPT } from './vehicle-ai-throttle.guard';
import { EmailVerifiedGuard } from '../auth/email-verified.guard';
import { AuthGuard } from '../auth/auth.guard';
import type { Auth } from '../auth/auth-instance';

function context(user?: { id: string; emailVerified: boolean }, id = 'listing'): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user, headers: {}, params: { id } }) }),
    getHandler: () => VehicleDetailController.prototype.ask,
    getClass: () => VehicleDetailController,
  } as unknown as ExecutionContext;
}
describe('Ask AI access and per-listing rate limit', () => {
  it('requires a session and verified email before consuming a question allowance', async () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, VehicleDetailController.prototype.ask)).toEqual([
      EmailVerifiedGuard,
      VehicleAiThrottleGuard,
    ]);
    const guard = new AuthGuard(
      { api: { getSession: vi.fn().mockResolvedValue(null) } } as unknown as Auth,
      new Reflector(),
    );
    await expect(guard.canActivate(context())).rejects.toThrow('Authentication required');
    expect(() =>
      new EmailVerifiedGuard().canActivate(context({ id: 'user', emailVerified: false })),
    ).toThrow('Verify your email');
    expect(new EmailVerifiedGuard().canActivate(context({ id: 'user', emailVerified: true }))).toBe(
      true,
    );
  });
  it('uses an atomic rolling hour keyed by both user and listing and returns 429', async () => {
    const evalScript = vi
      .fn()
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0)
      .mockResolvedValue(1);
    const guard = new VehicleAiThrottleGuard({ eval: evalScript } as unknown as Redis);
    expect(await guard.canActivate(context({ id: 'user', emailVerified: true }))).toBe(true);
    await expect(
      guard.canActivate(context({ id: 'user', emailVerified: true })),
    ).rejects.toMatchObject({ status: 429 });
    expect(await guard.canActivate(context({ id: 'user', emailVerified: true }, 'another'))).toBe(
      true,
    );
    expect(evalScript).toHaveBeenCalledWith(
      VEHICLE_AI_RATE_SCRIPT,
      1,
      'VEHICLE_AI_RATE:user:listing',
      expect.any(Number),
      expect.any(String),
    );
    expect(evalScript).toHaveBeenCalledWith(
      VEHICLE_AI_RATE_SCRIPT,
      1,
      'VEHICLE_AI_RATE:user:another',
      expect.any(Number),
      expect.any(String),
    );
  });
});
