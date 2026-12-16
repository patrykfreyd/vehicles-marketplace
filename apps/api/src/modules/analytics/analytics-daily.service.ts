import { Inject, Injectable } from '@nestjs/common';
import {
  ANALYTICS_DAY_MS,
  Prisma,
  analyticsUtcDay,
  type PrismaClient,
} from '@vehicles-marketplace/db';
import type { AnalyticsDailyReport, AnalyticsReportQuery } from '@vehicles-marketplace/validation';
import { DB } from '../../common/db/db.module';

const dateOnly = (date: Date) => date.toISOString().slice(0, 10);

@Injectable()
export class AnalyticsDailyService {
  constructor(@Inject(DB) private readonly db: PrismaClient) {}

  async report(query: AnalyticsReportQuery, now = new Date()): Promise<AnalyticsDailyReport> {
    const end = analyticsUtcDay(now);
    const start = new Date(end.getTime() - Number(query.days) * ANALYTICS_DAY_MS);
    const selection = {
      date: { gte: start, lt: end },
      dimension: query.dimension,
      value: query.value ?? '',
    };
    const [overview, search, catalogue, filters, latest] = await Promise.all([
      this.db.marketplaceMetricsDaily.findMany({ where: selection, orderBy: { date: 'asc' } }),
      this.db.searchMetricsDaily.findMany({
        where: selection,
        orderBy: [{ date: 'asc' }, { searchType: 'asc' }],
      }),
      this.db.$queryRaw<AnalyticsDailyReport['catalogue']>(Prisma.sql`
        WITH totals AS (
          SELECT CASE GROUPING(cm.model_id, cm.generation_id)
              WHEN 3 THEN 'make' WHEN 1 THEN 'model' ELSE 'generation' END AS level,
            cm.make_id, cm.model_id, cm.generation_id,
            SUM(cm.page_views)::int AS page_views, SUM(cm.search_appearances)::int AS appearances
          FROM catalogue_metrics_daily cm
          WHERE cm.date >= ${start}::date AND cm.date < ${end}::date
            AND cm.dimension = ${query.dimension} AND cm.value = ${query.value ?? ''}
          GROUP BY GROUPING SETS (
            (cm.make_id), (cm.make_id, cm.model_id), (cm.make_id, cm.model_id, cm.generation_id)
          )
          HAVING cm.make_id IS NOT NULL
            AND (GROUPING(cm.model_id) = 1 OR cm.model_id IS NOT NULL)
            AND (GROUPING(cm.generation_id) = 1 OR cm.generation_id IS NOT NULL)
        ), ranked AS (
          SELECT *, ROW_NUMBER() OVER (
            PARTITION BY level ORDER BY page_views + appearances DESC, make_id, model_id, generation_id
          ) AS rank FROM totals
        )
        SELECT cm.level, cm.make_id AS "makeId", cm.model_id AS "modelId", cm.generation_id AS "generationId",
          CONCAT_WS(' ', COALESCE(mk.name, cm.make_id), COALESCE(md.name, cm.model_id),
            COALESCE(g.code, cm.generation_id)) AS label,
          cm.page_views AS "pageViews", cm.appearances AS "searchAppearances"
        FROM ranked cm
        LEFT JOIN makes mk ON mk.id = cm.make_id
        LEFT JOIN models md ON md.id = cm.model_id
        LEFT JOIN generations g ON g.id = cm.generation_id
        WHERE cm.rank <= 100 ORDER BY cm.rank, cm.level
      `),
      this.filters(start, end),
      this.db.marketplaceMetricsDaily.findFirst({
        where: { dimension: 'all', value: '', date: { lt: end } },
        orderBy: { date: 'desc' },
        select: { date: true },
      }),
    ]);
    const samplesByDay = new Map<string, number>();
    for (const row of search) {
      if (row.searchType === 'DISCOVER') continue;
      const day = dateOnly(row.date);
      samplesByDay.set(day, (samplesByDay.get(day) ?? 0) + row.resultSamples);
    }
    return {
      overview: overview.map(({ id: _id, dimension: _dimension, value: _value, date, ...row }) => ({
        ...row,
        date: dateOnly(date),
        searchResultSamples: samplesByDay.get(dateOnly(date)) ?? 0,
      })),
      search: search.map(({ id: _id, dimension: _dimension, value: _value, date, ...row }) => ({
        date: dateOnly(date),
        ...row,
      })),
      catalogue,
      filters,
      lastAggregatedDate: latest ? dateOnly(latest.date) : null,
    };
  }

  private filters(start: Date, end: Date) {
    return this.db.$queryRaw<AnalyticsDailyReport['filters']>(Prisma.sql`
      SELECT observed.dimension, observed.value,
        COALESCE(mk.name, NULLIF(CONCAT_WS(' ', model_make.name, md.name, g.code), ''),
          observed.value) AS label
      FROM (
        SELECT DISTINCT dimension, value
        FROM marketplace_metrics_daily
        WHERE date >= ${start}::date AND date < ${end}::date AND dimension <> 'all'
      ) observed
      LEFT JOIN makes mk ON observed.dimension = 'make' AND mk.id = observed.value
      LEFT JOIN generations g ON observed.dimension = 'generation' AND g.id = observed.value
      LEFT JOIN models md ON md.id = CASE WHEN observed.dimension = 'model' THEN observed.value ELSE g.model_id END
      LEFT JOIN makes model_make ON model_make.id = md.make_id
      ORDER BY observed.dimension, label, observed.value
    `);
  }
}
