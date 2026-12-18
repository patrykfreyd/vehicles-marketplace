import { AsyncLocalStorage } from 'node:async_hooks';
import { isIP } from 'node:net';

export const registrationRequestIp = new AsyncLocalStorage<string | undefined>();

export function normalizeCreationIp(ip?: string): string | undefined {
  if (!ip || !isIP(ip)) return undefined;
  if (ip.startsWith('::ffff:') && isIP(ip.slice(7)) === 4) return ip.slice(7);
  if (isIP(ip) === 6) return new URL(`http://[${ip}]`).hostname.slice(1, -1);
  return ip;
}
