import { afterEach, describe, expect, it, vi } from 'vitest';

describe('web API origin', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('uses the origin published by each deployed host in the browser', async () => {
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://localhost:3001');

    for (const origin of ['https://api.test.example.com', 'https://api.example.com']) {
      vi.resetModules();
      vi.stubGlobal('window', { __VEHICLES_API_URL__: origin });
      expect((await import('./api-origin')).API_URL).toBe(origin);
    }
  });

  it('uses the runtime API_URL on the server', async () => {
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://localhost:3001');
    vi.stubEnv('API_URL', 'https://api.example.com');
    expect((await import('./api-origin')).API_URL).toBe('https://api.example.com');
  });

  it('preserves the configured local browser origin', async () => {
    vi.stubGlobal('window', {});
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'http://192.168.1.2:3001');
    expect((await import('./api-origin')).API_URL).toBe('http://192.168.1.2:3001');
  });
});
