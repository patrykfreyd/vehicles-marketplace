import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { db, Prisma } from '@vehicles-marketplace/db';
import {
  canApproveCatalogueRecord,
  slugifyPart,
  type ReliabilityNote,
  type ReliabilityNoteRequest,
  type ReliabilityReview,
} from '@vehicles-marketplace/catalogue-types';
import { invalidateResearchCache } from '@vehicles-marketplace/config';
import { createId } from '@vehicles-marketplace/utils';

const include = {
  source: { select: { name: true, url: true } },
} satisfies Prisma.CatalogueReliabilityNoteInclude;

function view(
  note: Prisma.CatalogueReliabilityNoteGetPayload<{ include: typeof include }>,
): ReliabilityNote {
  return {
    id: note.id,
    title: note.title,
    body: note.body,
    scope: note.derivativeId ? 'DERIVATIVE' : 'ENGINE',
    status: note.status,
    source: note.source,
  };
}

@Injectable()
export class ReliabilityService {
  private readonly logger = new Logger(ReliabilityService.name);

  private async targets(derivativeId: string) {
    const derivative = await db.derivative.findUnique({
      where: { id: derivativeId },
      select: {
        engineFamily: true,
        generation: { select: { model: { select: { makeId: true } } } },
      },
    });
    if (!derivative) throw new NotFoundException('Derivative not found');
    const engineSlug = slugifyPart(derivative.engineFamily ?? '');
    return {
      variant: { derivativeId },
      engine: engineSlug ? { makeId: derivative.generation.model.makeId, engineSlug } : null,
    };
  }

  async list(derivativeId: string) {
    const { variant, engine } = await this.targets(derivativeId);
    const notes = await db.catalogueReliabilityNote.findMany({
      where: { OR: engine ? [variant, engine] : [variant] },
      include,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return notes.map(view);
  }

  async create(derivativeId: string, input: ReliabilityNoteRequest) {
    const { variant, engine } = await this.targets(derivativeId);
    const target = input.scope === 'DERIVATIVE' ? variant : engine;
    if (!target) throw new ConflictException('Add an engine family to this derivative first');
    const note = await db.catalogueReliabilityNote.create({
      data: { id: createId('rel'), title: input.title, body: input.body, ...target },
      include,
    });
    return view(note);
  }

  async review(id: string, input: ReliabilityReview) {
    const result = await db.$transaction(async (tx) => {
      const current = await tx.catalogueReliabilityNote.findUnique({ where: { id }, include });
      if (!current) throw new NotFoundException('Reliability note not found');
      if (
        (input.action === 'review' && current.status === 'REVIEW_REQUIRED') ||
        (input.action === 'confirm' && current.status === 'SOURCE_CONFIRMED') ||
        (input.action === 'approve' && current.status === 'APPROVED') ||
        (input.action === 'reject' && current.status === 'DEPRECATED')
      )
        return current;

      const data: Prisma.CatalogueReliabilityNoteUpdateInput = {};
      switch (input.action) {
        case 'review':
          if (current.status === 'AI_DRAFT') data.status = 'REVIEW_REQUIRED';
          break;
        case 'confirm':
          if (current.status === 'REVIEW_REQUIRED' && input.sourceName) {
            data.status = 'SOURCE_CONFIRMED';
            data.source = {
              create: { id: createId('src'), name: input.sourceName, url: input.sourceUrl },
            };
          }
          break;
        case 'approve':
          if (current.sourceId && canApproveCatalogueRecord(current.status))
            data.status = 'APPROVED';
          break;
        case 'reject':
          data.status = 'DEPRECATED';
          break;
      }
      if (!data.status)
        throw new ConflictException('This action is unavailable for the current review status');
      try {
        return await tx.catalogueReliabilityNote.update({
          where: { id, status: current.status },
          data,
          include,
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
          throw new ConflictException('The note changed during review. Reload and try again.');
        }
        throw error;
      }
    });
    if (input.action !== 'review' && !(await invalidateResearchCache())) {
      this.logger.error(
        'Reliability note saved, but the research cache refresh could not be delivered.',
      );
    }
    return view(result);
  }
}
