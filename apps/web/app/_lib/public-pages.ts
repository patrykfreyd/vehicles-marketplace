import type { Metadata } from 'next';
import type { z } from 'zod';

export function siteUrl(path: string) {
  return new URL(path, process.env.APP_URL || 'http://localhost:3000').href;
}

export function publicMetadata(title: string, description: string, path: string): Metadata {
  return {
    title: `${title} | Vehicles Marketplace`,
    description,
    alternates: { canonical: siteUrl(path) },
  };
}

export async function readPublicPage<T>(
  endpoint: string,
  schema: z.ZodType<T>,
  catalogue = false,
): Promise<T | null> {
  const origin =
    process.env.INTERNAL_API_URL ||
    process.env.API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:3001';
  const response = await fetch(
    new URL(`/api/v1/research/${endpoint}`, origin),
    catalogue
      ? { cache: 'force-cache', next: { tags: ['research-catalogue'] } }
      : { cache: 'no-store' },
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Public page data request failed (${response.status})`);
  return schema.parse(await response.json());
}
