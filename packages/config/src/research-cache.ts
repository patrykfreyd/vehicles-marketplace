import { createHmac } from 'node:crypto';

export function researchCacheToken(authSecret: string) {
  return createHmac('sha256', authSecret).update('research-cache:v1').digest('hex');
}

export async function invalidateResearchCache(env = process.env): Promise<boolean> {
  if (!env.AUTH_SECRET) return false;
  const url = new URL(
    '/api/revalidate-research',
    env.INTERNAL_WEB_URL || env.APP_URL || 'http://localhost:3000',
  );
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${researchCacheToken(env.AUTH_SECRET)}` },
        signal: AbortSignal.timeout(2000),
        redirect: 'error',
      });
      if (response.ok) return true;
    } catch {
      // Retry transient web process and network errors after the DB commit.
    }
  }
  return false;
}
