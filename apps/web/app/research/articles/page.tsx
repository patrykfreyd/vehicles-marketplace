import Link from 'next/link';
import { z } from 'zod';
import { ArticleSummarySchema } from '@vehicles-marketplace/validation';
import { Card } from '@vehicles-marketplace/ui-web';
import { publicMetadata, readPublicPage } from '../../_lib/public-pages';

export const dynamic = 'force-dynamic';
export function generateMetadata() {
  return publicMetadata(
    'Car reviews and guides',
    'Read the latest car reviews and buying guides.',
    '/research/articles',
  );
}

export default async function ArticlesPage() {
  const articles = await readPublicPage('articles', z.array(ArticleSummarySchema));
  return (
    <main className="space-y-6" data-page-type="RESEARCH">
      <PageView pageType="RESEARCH" />
      <Link href="/research" className="text-primary underline">
        Car research
      </Link>
      <h1 className="text-4xl font-semibold">Car reviews and guides</h1>
      {articles?.length ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {articles.map((article) => (
            <li key={article.slug}>
              <Card>
                <Link
                  href={`/research/articles/${article.slug}`}
                  className="font-semibold underline"
                >
                  {article.title}
                </Link>
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <p>There are no published articles yet.</p>
      )}
    </main>
  );
}
import { PageView } from '../../_components/analytics';
