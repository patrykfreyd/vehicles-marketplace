'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { FormProvider, useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  ArticleInputSchema,
  ArticleSchema,
  ArticleSummarySchema,
  type Article,
} from '@vehicles-marketplace/validation';
import {
  applyApiFieldErrors,
  Button,
  Card,
  FormField,
  Input,
  showToast,
} from '@vehicles-marketplace/ui-web';
import { apiClient } from '../../_lib/api-client';

type Fields = {
  title: string;
  slug: string;
  bodyMarkdown: string;
  relatedMakeId: string;
  relatedModelId: string;
};
const empty: Fields = {
  title: '',
  slug: '',
  bodyMarkdown: '',
  relatedMakeId: '',
  relatedModelId: '',
};

async function loadArticles(signal?: AbortSignal) {
  const { data } = await apiClient.GET('/api/v1/admin/articles', { signal });
  return z.array(ArticleSummarySchema).parse(data);
}

function fields(article: Article): Fields {
  return {
    title: article.title,
    slug: article.slug,
    bodyMarkdown: article.bodyMarkdown,
    relatedMakeId: article.relatedMakeId ?? '',
    relatedModelId: article.relatedModelId ?? '',
  };
}

export default function ArticleAdminPage() {
  const [articles, setArticles] = useState<z.infer<typeof ArticleSummarySchema>[]>();
  const [article, setArticle] = useState<Article>();
  const [busy, setBusy] = useState(false);
  const form = useForm<Fields>({ defaultValues: empty });
  const { handleSubmit, reset, setError } = form;

  useEffect(() => {
    const controller = new AbortController();
    void loadArticles(controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) setArticles(items);
      })
      .catch(() => {
        if (!controller.signal.aborted) showToast('error', 'Unable to load articles.');
      });
    return () => controller.abort();
  }, []);

  async function open(slug: string) {
    setBusy(true);
    try {
      const { data } = await apiClient.GET('/api/v1/admin/articles/{slug}', {
        params: { path: { slug } },
      });
      const selected = ArticleSchema.parse(data);
      setArticle(selected);
      reset(fields(selected));
    } catch {
      showToast('error', 'Unable to open this article.');
    } finally {
      setBusy(false);
    }
  }

  function save(publish: boolean) {
    return handleSubmit(async (values) => {
      const result = ArticleInputSchema.safeParse({
        ...values,
        relatedMakeId: values.relatedMakeId.trim() || undefined,
        relatedModelId: values.relatedModelId.trim() || undefined,
        publish,
      });
      if (!result.success) {
        applyApiFieldErrors(setError, z.flattenError(result.error).fieldErrors);
        return;
      }
      setBusy(true);
      try {
        const saved = article
          ? await apiClient.PATCH('/api/v1/admin/articles/{slug}', {
              params: { path: { slug: article.slug } },
              body: result.data,
            })
          : await apiClient.POST('/api/v1/admin/articles', { body: result.data });
        if (!saved.response.ok) {
          showToast(
            'error',
            saved.response.status === 409
              ? 'This slug is already in use.'
              : 'Unable to save the article. Check its related make and model.',
          );
          return;
        }
        const next = ArticleSchema.parse(saved.data);
        setArticle(next);
        reset(fields(next));
        showToast('success', next.publishedAt ? 'Article published.' : 'Draft saved.');
        try {
          setArticles(await loadArticles());
        } catch {
          showToast('error', 'Unable to refresh the article list.');
        }
      } catch {
        showToast('error', 'Unable to save the article.');
      } finally {
        setBusy(false);
      }
    });
  }

  const inputs = [
    ['title', 'Title'],
    ['slug', 'URL slug'],
    ['relatedMakeId', 'Related make ID (optional)'],
    ['relatedModelId', 'Related model ID (optional)'],
  ] as const;
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold">Car reviews and guides</h1>
      <div className="grid gap-6 md:grid-cols-[minmax(12rem,1fr)_3fr]">
        <Card className="space-y-3">
          <Button
            disabled={busy}
            variant="secondary"
            onClick={() => {
              setArticle(undefined);
              reset(empty);
            }}
          >
            New article
          </Button>
          <ul className="space-y-2">
            {articles?.map((item) => (
              <li key={item.slug}>
                <button
                  type="button"
                  className="text-left underline disabled:opacity-50"
                  disabled={busy}
                  onClick={() => void open(item.slug)}
                >
                  {item.title}{' '}
                  <span className="text-sm text-textMuted">
                    · {item.publishedAt ? 'Published' : 'Draft'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <FormProvider {...form}>
            <form className="space-y-4" onSubmit={save(Boolean(article?.publishedAt))}>
              <fieldset disabled={busy} className="space-y-4">
                {inputs.map(([name, label]) => (
                  <FormField<Fields>
                    key={name}
                    name={name}
                    label={label}
                    render={(field) => <Input {...field} />}
                  />
                ))}
                <FormField<Fields>
                  name="bodyMarkdown"
                  label="Article body (Markdown)"
                  render={({ invalid, ...field }) => (
                    <textarea
                      {...field}
                      aria-invalid={invalid || undefined}
                      rows={14}
                      className="w-full rounded-md border border-borderStrong bg-background p-3 font-mono"
                    />
                  )}
                />
                <div className="flex flex-wrap items-center gap-3">
                  <Button type="submit">
                    {article?.publishedAt ? 'Save changes' : 'Save draft'}
                  </Button>
                  {article?.publishedAt ? (
                    <>
                      <Button type="button" variant="secondary" onClick={() => void save(false)()}>
                        Unpublish
                      </Button>
                      <Link
                        href={`/research/articles/${article.slug}`}
                        className="text-primary underline"
                      >
                        View article
                      </Link>
                    </>
                  ) : (
                    <Button type="button" variant="secondary" onClick={() => void save(true)()}>
                      Publish
                    </Button>
                  )}
                </div>
              </fieldset>
            </form>
          </FormProvider>
        </Card>
      </div>
    </div>
  );
}
