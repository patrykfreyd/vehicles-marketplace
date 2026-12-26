import { writeFileSync } from 'node:fs';

const origin = new URL(process.env.API_URL || 'http://localhost:3001');
if (
  !['http:', 'https:'].includes(origin.protocol) ||
  origin.pathname !== '/' ||
  origin.search ||
  origin.hash ||
  origin.username ||
  origin.password
) {
  throw new Error('API_URL must be an HTTP(S) origin');
}

writeFileSync(
  new URL('../apps/web/public/runtime-config.js', import.meta.url),
  `window.__VEHICLES_API_URL__ = ${JSON.stringify(origin.origin)};\n`,
);
