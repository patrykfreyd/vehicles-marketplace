import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';
import { AdminGuard } from '../auth/admin.guard';
import { AnalyticsAdminController } from './analytics-admin.controller';

describe('Admin analytics access', () => {
  it('applies the existing admin guard to every report route', () => {
    expect(Reflect.getMetadata(GUARDS_METADATA, AnalyticsAdminController)).toContain(AdminGuard);
  });
});
