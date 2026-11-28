import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { db, Prisma } from '@vehicles-marketplace/db';
import { createId } from '@vehicles-marketplace/utils';
import type { ArticleInput } from '@vehicles-marketplace/validation';

const articleSelect = {
  id: true,
  slug: true,
  title: true,
  bodyMarkdown: true,
  relatedMakeId: true,
  relatedModelId: true,
  publishedAt: true,
} satisfies Prisma.ArticleSelect;

@Injectable()
export class EditorialService {
  async list(publicOnly: boolean) {
    const articles = await db.article.findMany({
      where: publicOnly ? { publishedAt: { lte: new Date() } } : undefined,
      select: { slug: true, title: true, publishedAt: true },
      orderBy: publicOnly
        ? [{ publishedAt: 'desc' }, { slug: 'asc' }]
        : [{ updatedAt: 'desc' }, { slug: 'asc' }],
    });
    return articles.map((article) => ({
      ...article,
      publishedAt: article.publishedAt?.toISOString() ?? null,
    }));
  }

  async get(slug: string, publicOnly: boolean) {
    const article = await db.article.findUnique({
      where: { slug, ...(publicOnly && { publishedAt: { lte: new Date() } }) },
      select: articleSelect,
    });
    if (!article) throw new NotFoundException('Article not found');
    return { ...article, publishedAt: article.publishedAt?.toISOString() ?? null };
  }

  async save(authorUserId: string, input: ArticleInput, slug?: string) {
    const { publish, relatedMakeId, relatedModelId, ...rest } = input;
    const [make, model, existing] = await Promise.all([
      relatedMakeId
        ? db.make.findUnique({ where: { id: relatedMakeId }, select: { id: true } })
        : null,
      relatedModelId
        ? db.model.findUnique({ where: { id: relatedModelId }, select: { makeId: true } })
        : null,
      slug ? this.get(slug, false) : null,
    ]);
    if (relatedMakeId && !make) throw new BadRequestException('Related make not found');
    if (relatedModelId && (!model || (relatedMakeId && model.makeId !== relatedMakeId))) {
      throw new BadRequestException('Related model must belong to the selected make');
    }
    const data = {
      ...rest,
      relatedMakeId: relatedMakeId ?? model?.makeId ?? null,
      relatedModelId: relatedModelId ?? null,
      publishedAt: publish
        ? existing?.publishedAt
          ? new Date(existing.publishedAt)
          : new Date()
        : null,
    };
    try {
      const article = existing
        ? await db.article.update({ where: { id: existing.id }, data, select: articleSelect })
        : await db.article.create({
            data: { id: createId('art'), authorUserId, ...data },
            select: articleSelect,
          });
      return { ...article, publishedAt: article.publishedAt?.toISOString() ?? null };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('An article already uses this slug');
      }
      throw error;
    }
  }
}
