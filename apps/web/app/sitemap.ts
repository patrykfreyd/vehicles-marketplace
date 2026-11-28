import type { MetadataRoute } from 'next';
import { z } from 'zod';
import { SitemapEntrySchema } from '@vehicles-marketplace/validation';
import { readPublicPage, siteUrl } from './_lib/public-pages';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const entries = await readPublicPage('sitemap', z.array(SitemapEntrySchema));
  if (!entries) throw new Error('Sitemap data is unavailable');
  const pages = [
    '/',
    '/research',
    '/research/articles',
    '/buy',
    '/sell',
    '/ai-car-finder',
    '/how-it-works',
    '/pricing',
    '/trust',
    '/search',
  ];
  return [
    ...pages.map((path) => ({ url: siteUrl(path) })),
    ...entries.map(({ path, updatedAt }) => ({ url: siteUrl(path), lastModified: updatedAt })),
  ];
}
