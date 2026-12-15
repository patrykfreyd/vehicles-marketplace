import { randomUUID } from 'node:crypto';
import type Redis from 'ioredis';

const CONSUME = `
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[3]) then return 0 end
redis.call('ZADD', KEYS[1], now, ARGV[4])
redis.call('PEXPIRE', KEYS[1], window)
return 1`;

export async function consumeRollingLimit(
  redis: Redis,
  key: string,
  windowMs: number,
  limit: number,
) {
  return (await redis.eval(CONSUME, 1, key, Date.now(), windowMs, limit, randomUUID())) === 1;
}
