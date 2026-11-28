import {
  Inject,
  Injectable,
  HttpException,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type Redis from 'ioredis';
import type { Request } from 'express';
import { randomUUID } from 'node:crypto';
import { REDIS } from '../../common/redis/redis.module';

export const VEHICLE_AI_RATE_SCRIPT = `
local now = tonumber(ARGV[1])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - 3600000)
if redis.call('ZCARD', KEYS[1]) >= 30 then return 0 end
redis.call('ZADD', KEYS[1], now, ARGV[2])
redis.call('PEXPIRE', KEYS[1], 3600000)
return 1`;
@Injectable()
export class VehicleAiThrottleGuard implements CanActivate {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    if (!request.user) throw new UnauthorizedException();
    const allowed = await this.redis.eval(
      VEHICLE_AI_RATE_SCRIPT,
      1,
      `VEHICLE_AI_RATE:${request.user.id}:${request.params.id}`,
      Date.now(),
      randomUUID(),
    );
    if (allowed !== 1)
      throw new HttpException(
        'You have reached 30 questions about this listing per hour. Try again later.',
        429,
      );
    return true;
  }
}
