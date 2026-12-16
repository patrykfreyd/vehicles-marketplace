import { cache } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Markdown from 'react-markdown';
import { ArticleSchema } from '@vehicles-marketplace/validation';
import { catalogueChildSegment, ResearchPageSchema } from '@vehicles-marketplace/catalogue-types';
import { publicMetadata, readPublicPage } from '../../../_lib/public-pages';
import { PageView } from '../../../_components/analytics';

export const dynamic = 'force-dynamic';

const articleBySlug = cache(async (slug: string) => {
  const article = await readPublicPage(`articles/${encodeURIComponent(slug)}`, ArticleSchema);
  if (!article) notFound();
  return article;
});
type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const article = await articleBySlug((await params).slug);
  return publicMetadata(
    article.title,
    `Read ${article.title} in Car reviews and guides.`,
    `/research/articles/${article.slug}`,
  );
}

export default async function ArticlePage({ params }: Props) {
  const article = await articleBySlug((await params).slug);
  const make = article.relatedMakeId;
  const model = article.relatedModelId;
  const relatedPath = make && (model ? `${make}/${catalogueChildSegment(model, make)}` : make);
  const related = relatedPath
    ? await readPublicPage(
        `catalogue?path=${encodeURIComponent(relatedPath)}`,
        ResearchPageSchema,
        true,
      )
    : null;
  return (
    <main
      className="max-w-3xl space-y-6"
      data-page-type="RESEARCH"
      data-catalogue-id={related?.catalogueId}
    >
      <PageView
        key={article.slug}
        pageType="RESEARCH"
        catalogueId={related?.catalogueId}
        dimensions={{
          makeId: make ?? undefined,
          modelId: model ?? undefined,
        }}
      />
      <Link href="/research/articles" className="text-primary underline">
        Car reviews and guides
      </Link>
      <article className="space-y-5">
        <header className="space-y-3 border-b border-border pb-5">
          <h1 className="text-4xl font-semibold">{article.title}</h1>
          {article.publishedAt && (
            <time className="text-textMuted" dateTime={article.publishedAt}>
              {new Intl.DateTimeFormat('en-GB', {
                dateStyle: 'long',
                timeZone: 'Europe/London',
              }).format(new Date(article.publishedAt))}
            </time>
          )}
        </header>
        <div className="space-y-4 [&_a]:text-primary [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:pl-4 [&_h1]:text-2xl [&_h1]:font-semibold [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:text-lg [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-6 [&_pre]:overflow-x-auto [&_ul]:list-disc [&_ul]:pl-6">
          <Markdown skipHtml>{article.bodyMarkdown}</Markdown>
        </div>
      </article>
      {related && (
        <Link href={related.path} className="text-primary underline">
          {related.title}
        </Link>
      )}
    </main>
  );
}
