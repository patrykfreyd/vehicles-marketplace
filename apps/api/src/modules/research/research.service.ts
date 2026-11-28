import { Injectable, NotFoundException } from '@nestjs/common';
import { db, Prisma } from '@vehicles-marketplace/db';
import {
  catalogueChildSegment,
  researchDerivativePath,
  slugifyPart,
  type ResearchPage,
} from '@vehicles-marketplace/catalogue-types';
import { SearchRequestSchema } from '@vehicles-marketplace/validation';

const approved = { status: 'APPROVED' } as const;
const visibleGeneration = { derivatives: { some: approved } };
const visibleModel = { generations: { some: visibleGeneration } };
const ROOT = { label: 'Research', path: '/research' };
const PUBLIC_RELIABILITY = ['SOURCE_CONFIRMED', 'APPROVED'] as const;
const rangeFields = {
  powerBhp: true,
  torqueNm: true,
  zeroToSixtyTwoSeconds: true,
  topSpeedMph: true,
  lengthMm: true,
  widthMm: true,
  heightMm: true,
  bootCapacityLitres: true,
  combinedMpg: true,
  insuranceGroup: true,
} satisfies Prisma.DerivativeMinAggregateInputType;

type Summary = NonNullable<ResearchPage['summary']>;

async function catalogueSummary(scope: Prisma.DerivativeWhereInput): Promise<Summary> {
  const where = { ...scope, ...approved };
  const [ranges, shapes, engineFamilies, equipment] = await Promise.all([
    db.derivative.aggregate({ where, _count: true, _min: rangeFields, _max: rangeFields }),
    db.derivative.groupBy({ where, by: ['bodyStyle', 'fuel'] }),
    db.derivative.findMany({
      where: { ...where, engineFamily: { not: null } },
      distinct: ['engineFamily'],
      select: {
        id: true,
        engineFamily: true,
        generationId: true,
        generation: { select: { modelId: true, model: { select: { makeId: true } } } },
      },
      orderBy: [{ engineFamily: 'asc' }, { id: 'asc' }],
    }),
    db.equipment.findMany({
      where: { derivatives: { some: { derivative: where } } },
      select: { name: true },
      orderBy: { name: 'asc' },
    }),
  ]);
  function bounds(field: keyof typeof rangeFields): [number, number] | undefined {
    const low = ranges._min[field];
    const high = ranges._max[field];
    return low === null || high === null ? undefined : [low, high];
  }
  return {
    variantCount: ranges._count,
    bodyStyles: [...new Set(shapes.map((row) => row.bodyStyle))].sort(),
    fuels: [...new Set(shapes.map((row) => row.fuel))].sort(),
    engines: engineFamilies.flatMap((row) => {
      const slug = row.engineFamily && slugifyPart(row.engineFamily);
      if (!slug || !row.engineFamily) return [];
      const path = researchDerivativePath(
        row.generation.model.makeId,
        row.generation.modelId,
        row.generationId,
        row.id,
      );
      return [{ label: row.engineFamily, path: `${path}/engines/${slug}` }];
    }),
    equipment: [...new Set(equipment.map((row) => row.name))],
    powerBhp: bounds('powerBhp'),
    torqueNm: bounds('torqueNm'),
    zeroToSixtyTwoSeconds: bounds('zeroToSixtyTwoSeconds'),
    topSpeedMph: bounds('topSpeedMph'),
    lengthMm: bounds('lengthMm'),
    widthMm: bounds('widthMm'),
    heightMm: bounds('heightMm'),
    bootCapacityLitres: bounds('bootCapacityLitres'),
    combinedMpg: bounds('combinedMpg'),
    insuranceGroup: bounds('insuranceGroup'),
  };
}

@Injectable()
export class ResearchService {
  async catalogue(path?: string): Promise<ResearchPage | null> {
    if (!path) {
      const makes = await db.make.findMany({
        where: { models: { some: visibleModel } },
        select: { id: true, name: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      });
      return {
        type: 'RESEARCH',
        title: 'Car research',
        description:
          'Browse car makes, models and generations. Find specifications, engine details and cars for sale.',
        path: ROOT.path,
        breadcrumb: [],
        children: makes.map((make) => ({ label: make.name, path: `/research/${make.id}` })),
      };
    }

    const parts = path.split('/');
    const [makeId, model, generation, variant, engineDir, engine] = parts;
    if (!makeId || (parts.length > 4 && (parts.length !== 6 || engineDir !== 'engines')))
      return null;
    const scopedModelId = `${makeId}-${model}`;
    const make = await db.make.findFirst({
      where: { id: makeId, models: { some: visibleModel } },
      select: {
        name: true,
        models: {
          where: { ...visibleModel, ...(model && { id: { in: [scopedModelId, model] } }) },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            name: true,
            ...(model && {
              generations: {
                where: {
                  ...visibleGeneration,
                  ...(generation && {
                    id: {
                      in: [`${scopedModelId}-${generation}`, `${model}-${generation}`, generation],
                    },
                  }),
                },
                orderBy: [{ productionStartYear: 'desc' }, { id: 'asc' }],
                select: {
                  id: true,
                  code: true,
                  productionStartYear: true,
                  productionEndYear: true,
                },
              },
            }),
          },
        },
      },
    });
    if (!make) return null;

    const makeLink = { label: make.name, path: `/research/${makeId}` };
    if (!model) {
      return {
        type: 'MAKE',
        catalogueId: makeId,
        title: `${make.name} research`,
        description: `Browse ${make.name} models, specifications and cars for sale.`,
        path: makeLink.path,
        breadcrumb: [ROOT],
        children: make.models.map((item) => ({
          label: item.name,
          path: `${makeLink.path}/${catalogueChildSegment(item.id, makeId)}`,
        })),
        search: SearchRequestSchema.parse({ makeIds: [makeId] }),
        summary: await catalogueSummary({ generation: { model: { makeId } } }),
      };
    }

    const modelRow =
      make.models.find((item) => item.id === scopedModelId) ??
      make.models.find((item) => catalogueChildSegment(item.id, makeId) === model);
    if (!modelRow) return null;
    const modelId = modelRow.id;
    const modelLink = { label: modelRow.name, path: `${makeLink.path}/${model}` };
    const modelTitle = `${make.name} ${modelRow.name}`;
    if (!generation) {
      return {
        type: 'MODEL',
        catalogueId: modelId,
        title: `${modelTitle} research`,
        description: `Explore ${modelTitle} generations, specifications and cars for sale.`,
        path: modelLink.path,
        breadcrumb: [ROOT, makeLink],
        children: modelRow.generations.map((item) => ({
          label: `${item.code} (${item.productionStartYear}–${item.productionEndYear ?? 'present'})`,
          path: `${modelLink.path}/${catalogueChildSegment(item.id, modelId)}`,
        })),
        search: SearchRequestSchema.parse({ modelIds: [modelId] }),
        summary: await catalogueSummary({ generation: { modelId } }),
      };
    }

    const generationRow =
      modelRow.generations.find((item) => item.id === `${modelId}-${generation}`) ??
      modelRow.generations.find((item) => catalogueChildSegment(item.id, modelId) === generation);
    if (!generationRow) return null;
    const generationId = generationRow.id;
    const generationLink = { label: generationRow.code, path: `${modelLink.path}/${generation}` };
    const variants = await db.derivative.findMany({
      where: { generationId, ...approved },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: { id: true, name: true },
    });
    const links = variants.map((item) => ({
      id: item.id,
      label: item.name,
      path: researchDerivativePath(makeId, modelId, generationId, item.id),
    }));
    if (!variant) {
      return {
        type: 'GENERATION',
        catalogueId: generationId,
        title: `${modelTitle} ${generationRow.code}`,
        description: `Explore ${modelTitle} ${generationRow.code} (${generationRow.productionStartYear}–${generationRow.productionEndYear ?? 'present'}) specifications, variants and cars for sale.`,
        path: generationLink.path,
        breadcrumb: [ROOT, makeLink, modelLink],
        children: links,
        search: SearchRequestSchema.parse({ generationIds: [generationId] }),
        summary: await catalogueSummary({ generationId }),
      };
    }

    const variantLink = links.find((link) => link.path === `${generationLink.path}/${variant}`);
    if (!variantLink) return null;
    const record = await db.derivative.findUnique({
      where: { id: variantLink.id, ...approved },
      include: {
        catalogueEquipment: {
          include: { equipment: { select: { name: true } } },
          orderBy: { equipment: { name: 'asc' } },
        },
      },
    });
    if (!record) return null;
    const { catalogueEquipment, ...fields } = record;
    const engineSlug = record.engineFamily ? slugifyPart(record.engineFamily) : '';
    const engineLink =
      record.engineFamily && engineSlug
        ? { label: record.engineFamily, path: `${variantLink.path}/engines/${engineSlug}` }
        : undefined;
    if (engine && (engine !== engineSlug || !engineLink)) return null;

    const notes = await db.catalogueReliabilityNote.findMany({
      where: {
        status: { in: [...PUBLIC_RELIABILITY] },
        sourceId: { not: null },
        OR: [
          ...(!engine ? [{ derivativeId: record.id }] : []),
          ...(engineSlug ? [{ makeId, engineSlug }] : []),
        ],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, title: true, body: true, source: { select: { name: true, url: true } } },
    });
    const variantTitle = `${make.name} ${record.name}`;
    return {
      type: engineLink && engine ? 'ENGINE' : 'DERIVATIVE',
      catalogueId: engineLink && engine ? `${makeId}-${engineSlug}` : record.id,
      title: engineLink && engine ? `${variantTitle} ${engineLink.label} engine` : variantTitle,
      description:
        engineLink && engine
          ? `Engine specifications and reliability information for the ${variantTitle} ${engineLink.label}.`
          : `${variantTitle} (${generationRow.code}) specifications, performance, running costs and cars for sale.`,
      path: engineLink && engine ? engineLink.path : variantLink.path,
      breadcrumb: [ROOT, makeLink, modelLink, generationLink, ...(engine ? [variantLink] : [])],
      children: [],
      search: SearchRequestSchema.parse({ derivativeIds: [record.id] }),
      derivative: {
        ...fields,
        doors: fields.doors ?? undefined,
        seats: fields.seats ?? undefined,
        engineCapacityCc: fields.engineCapacityCc ?? undefined,
        cylinders: fields.cylinders ?? undefined,
        configuration: fields.configuration ?? undefined,
        aspiration: fields.aspiration ?? undefined,
        engineFamily: fields.engineFamily ?? undefined,
        powerBhp: fields.powerBhp ?? undefined,
        torqueNm: fields.torqueNm ?? undefined,
        drivetrainManufacturerName: fields.drivetrainManufacturerName ?? undefined,
        zeroToSixtyTwoSeconds: fields.zeroToSixtyTwoSeconds ?? undefined,
        topSpeedMph: fields.topSpeedMph ?? undefined,
        combinedMpg: fields.combinedMpg ?? undefined,
        insuranceGroup: fields.insuranceGroup ?? undefined,
        bootCapacityLitres: fields.bootCapacityLitres ?? undefined,
        lengthMm: fields.lengthMm ?? undefined,
        widthMm: fields.widthMm ?? undefined,
        heightMm: fields.heightMm ?? undefined,
      },
      equipment: catalogueEquipment.map(({ equipment, fitment }) => ({
        name: equipment.name,
        fitment,
      })),
      reliability: notes.flatMap(({ source, ...note }) => (source ? [{ ...note, source }] : [])),
      engine: engine ? undefined : engineLink,
    };
  }

  async marketPrices(derivativeId: string) {
    const derivative = await db.derivative.findUnique({
      where: { id: derivativeId, ...approved },
      select: { id: true },
    });
    if (!derivative) throw new NotFoundException('Derivative not found');
    const [prices] = await db.$queryRaw<
      {
        count: number;
        minPence: number | null;
        medianPence: number | null;
        maxPence: number | null;
      }[]
    >(Prisma.sql`
      SELECT count(*)::int AS count,
             min(l.price_pence) AS "minPence",
             round(percentile_cont(0.5) WITHIN GROUP (ORDER BY l.price_pence))::int AS "medianPence",
             max(l.price_pence) AS "maxPence"
      FROM listings l
      JOIN vehicles v ON v.id = l.vehicle_id
      JOIN derivatives d ON d.id = v.derivative_id
      WHERE l.status IN ('LIVE', 'RESERVED') AND d.status = 'APPROVED' AND d.id = ${derivativeId}
    `);
    return prices!;
  }
}
