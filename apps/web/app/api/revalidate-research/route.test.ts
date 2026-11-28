import { afterEach, describe, expect, it, vi } from 'vitest';
import { revalidatePath, revalidateTag } from 'next/cache';
import { researchCacheToken } from '@vehicles-marketplace/config';
import { POST } from './route';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('research cache webhook', () => {
  it('rejects a missing or incorrect token', () => {
    vi.stubEnv('AUTH_SECRET', 'fixture-secret');
    const url = 'http://localhost/api/revalidate-research';
    expect(POST(new Request(url)).status).toBe(401);
    expect(
      POST(new Request(url, { headers: { authorization: `Bearer ${'0'.repeat(64)}` } })).status,
    ).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('expires catalogue data and the rendered research hierarchy', () => {
    vi.stubEnv('AUTH_SECRET', 'fixture-secret');
    const token = researchCacheToken('fixture-secret');
    const request = new Request('http://localhost/api/revalidate-research', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(POST(request).status).toBe(204);
    expect(revalidateTag).toHaveBeenCalledWith('research-catalogue', { expire: 0 });
    expect(revalidatePath).toHaveBeenCalledWith('/research', 'layout');
  });
});
