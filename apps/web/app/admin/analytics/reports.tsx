'use client';

import { useState, type ReactNode } from 'react';
import { Card, EmptyState } from '@vehicles-marketplace/ui-web';
import type {
  AnalyticsAttributionReport,
  AnalyticsDailyReport,
  AnalyticsDemandReport,
} from '@vehicles-marketplace/validation';

type OverviewRow = AnalyticsDailyReport['overview'][number];
const number = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat('en-GB', { style: 'percent', maximumFractionDigits: 1 });
const dateLabel = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const display = (value: number | null) => (value === null ? '—' : number.format(value));
const rate = (value: number | null) => (value === null ? '—' : percent.format(value));

const metrics = [
  ['dailyActiveUsers', 'Daily active users'],
  ['weeklyActiveUsers', 'Weekly active users'],
  ['monthlyActiveUsers', 'Monthly active users'],
  ['newVisitors', 'New visitors'],
  ['returningVisitors', 'Returning visitors'],
  ['registrations', 'Registrations'],
  ['searchesPerformed', 'Searches'],
  ['searchZeroResultRate', 'Zero-result rate'],
  ['liveListings', 'Live listings'],
  ['newListings', 'New listings'],
  ['listingsSold', 'Listings marked sold'],
  ['totalImpressions', 'Listing impressions'],
  ['totalViews', 'Listing views'],
  ['totalLikes', 'Likes'],
  ['totalWatchlists', 'Watchlist adds'],
  ['totalEnquiries', 'Enquiries'],
  ['totalViewingRequests', 'Viewing requests'],
  ['avgHoursToFirstEnquiry', 'Average hours to first enquiry'],
  ['avgDaysToSale', 'Average days to sale'],
] as const satisfies readonly [Exclude<keyof OverviewRow, 'date'>, string][];

function Table({
  title,
  headings,
  rows,
}: {
  title: string;
  headings: string[];
  rows: { key: string; cells: ReactNode[] }[];
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">{title}</caption>
        <thead>
          <tr>
            {headings.map((heading, i) => (
              <th
                key={heading}
                scope="col"
                className={`border-b border-border p-3 font-semibold ${i === 0 ? 'text-left' : 'text-right'}`}
              >
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, cells }) => (
            <tr key={key} className="border-b border-border last:border-0">
              {cells.map((cell, i) =>
                i === 0 ? (
                  <th key={headings[i]} scope="row" className="p-3 text-left font-medium">
                    {cell}
                  </th>
                ) : (
                  <td key={headings[i]} className="p-3 text-right tabular-nums">
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Trend({
  rows,
  format,
  title,
}: {
  rows: { date: string; value: number | null }[];
  format: (value: number | null) => string;
  title: string;
}) {
  const maximum = Math.max(0, ...rows.map(({ value }) => value ?? 0));
  const start = new Date(rows[0]!.date).getTime();
  const end = new Date(rows.at(-1)!.date).getTime();
  const byDay = new Map(rows.map((row) => [row.date, row.value]));
  const dayMs = 86_400_000;
  const days = Array.from({ length: Math.round((end - start) / dayMs) + 1 }, (_, index) =>
    new Date(start + index * dayMs).toISOString().slice(0, 10),
  );
  return (
    <>
      <figure aria-label={title} className="mt-4">
        {rows.some(({ value }) => value !== null) ? (
          <div aria-hidden="true">
            <div className="grid grid-cols-[auto_1fr] gap-2">
              <div className="flex flex-col justify-between text-right text-xs text-textMuted">
                <span>{format(maximum)}</span>
                <span>{format(0)}</span>
              </div>
              <div className="flex h-36 items-end gap-px border-b border-border">
                {days.map((date) => {
                  const value = byDay.get(date);
                  return (
                    <div
                      key={date}
                      className="min-w-0 flex-1 bg-primary"
                      style={{
                        height: value && maximum ? `${(value / maximum) * 100}%` : 0,
                      }}
                    />
                  );
                })}
              </div>
            </div>
            <div className="mt-1 flex justify-between text-xs text-textMuted">
              <span>{dateLabel.format(new Date(start))}</span>
              {start !== end && <span>{dateLabel.format(new Date(end))}</span>}
            </div>
          </div>
        ) : (
          <p className="text-sm text-textMuted">
            No measurements for this metric in the selected period.
          </p>
        )}
      </figure>
      <details className="mt-4">
        <summary className="text-sm font-medium">Daily values</summary>
        <Table
          title={title}
          headings={['Date (UTC)', 'Value']}
          rows={[...rows].reverse().map(({ date, value }) => ({
            key: date,
            cells: [date, format(value)],
          }))}
        />
      </details>
    </>
  );
}

export function Overview({ data }: { data: OverviewRow[] }) {
  const [metric, setMetric] = useState<(typeof metrics)[number][0]>('dailyActiveUsers');
  const latest = data.at(-1)!;
  const title = metrics.find(([id]) => id === metric)![1];
  const totals = [
    ['Daily active users', display(latest.dailyActiveUsers)],
    ['Search success', rate(latest.searchResultSamples ? 1 - latest.searchZeroResultRate : null)],
    ['Live listings', display(latest.liveListings)],
    ['Enquiries', display(latest.totalEnquiries)],
  ];
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {totals.map(([name, value]) => (
          <Card key={name}>
            <p className="text-sm text-textMuted">{name}</p>
            <p className="text-2xl font-semibold tabular-nums">{value}</p>
            <p className="text-xs text-textMuted">{latest.date} UTC</p>
          </Card>
        ))}
      </div>
      <Card>
        <h2 className="text-lg font-semibold">Daily trends</h2>
        <label className="mt-2 inline-grid gap-1 text-sm font-medium">
          Metric
          <select
            className="rounded-md border border-border bg-surface p-2"
            value={metric}
            onChange={(event) => setMetric(event.target.value as typeof metric)}
          >
            {metrics.map(([key, title]) => (
              <option key={key} value={key}>
                {title}
              </option>
            ))}
          </select>
        </label>
        <Trend
          title={title}
          format={metric === 'searchZeroResultRate' ? rate : display}
          rows={data.map((row) => ({
            date: row.date,
            value:
              metric === 'searchZeroResultRate' && !row.searchResultSamples ? null : row[metric],
          }))}
        />
      </Card>
    </div>
  );
}

const searchTypes: Record<string, string> = {
  STANDARD: 'Standard',
  ADVANCED: 'Advanced',
  AI_SEARCH: 'AI search',
  DISCOVER: 'Discover',
};
export function SearchReport({ data }: { data: AnalyticsDailyReport['search'] }) {
  if (!data.length) return <EmptyState title="No search activity in this period" />;
  const byType = new Map<
    string,
    { requests: number; misses: number; samples: number; results: number }
  >();
  for (const row of data) {
    const total = byType.get(row.searchType) ?? { requests: 0, misses: 0, samples: 0, results: 0 };
    total.requests += row.searchCount;
    total.misses += row.zeroResultCount;
    total.samples += row.resultSamples;
    total.results += (row.avgResultCount ?? 0) * row.resultSamples;
    byType.set(row.searchType, total);
  }
  return (
    <Card>
      <h2 className="text-lg font-semibold">Search by type</h2>
      <Table
        title="Search by type"
        headings={[
          'Type',
          'Searches',
          'Zero results',
          'Zero-result rate',
          'Success rate',
          'Avg. results',
        ]}
        rows={[...byType].map(([key, item]) => ({
          key,
          cells: [
            searchTypes[key] ?? key,
            display(item.requests),
            display(item.misses),
            rate(item.samples ? item.misses / item.samples : null),
            rate(item.samples ? 1 - item.misses / item.samples : null),
            display(item.samples ? item.results / item.samples : null),
          ],
        }))}
      />
      {byType.has('DISCOVER') && (
        <p className="mt-2 text-sm text-textMuted">
          Discover measures feed sessions and cars shown on the day the session started.
        </p>
      )}
    </Card>
  );
}

export function CatalogueReport({ data }: { data: AnalyticsDailyReport['catalogue'] }) {
  const [level, setLevel] = useState<(typeof data)[number]['level']>('make');
  if (!data.length) return <EmptyState title="No catalogue activity in this period" />;
  const rows = data.filter((row) => row.level === level);
  return (
    <Card>
      <h2 className="text-lg font-semibold">Catalogue demand</h2>
      <label className="mt-2 inline-grid gap-1 text-sm font-medium">
        Group by
        <select
          className="rounded-md border border-border bg-surface p-2"
          value={level}
          onChange={(event) => setLevel(event.target.value as typeof level)}
        >
          <option value="make">Make</option>
          <option value="model">Model</option>
          <option value="generation">Generation</option>
        </select>
      </label>
      {rows.length ? (
        <Table
          title="Catalogue demand"
          headings={['Catalogue', 'Page views', 'Search appearances']}
          rows={rows.map((row) => ({
            key: JSON.stringify([row.makeId, row.modelId, row.generationId]),
            cells: [row.label, display(row.pageViews), display(row.searchAppearances)],
          }))}
        />
      ) : (
        <p className="mt-3 text-sm text-textMuted">No activity at this catalogue level.</p>
      )}
    </Card>
  );
}

export function DemandGap({ data }: { data: AnalyticsDemandReport }) {
  if (!data.items.length)
    return (
      <EmptyState
        title="No repeated searches with a confirmed supply gap"
        description="This report checks repeated, recorded search criteria against current live stock."
      />
    );
  return (
    <Card>
      <h2 className="text-lg font-semibold">Marketplace Demand Gap</h2>
      <p className="mt-1 text-sm text-textMuted">
        Repeated zero-result searches checked against live stock.
      </p>
      <Table
        title="Marketplace Demand Gap"
        headings={['Search criteria', 'Searches', 'Live listings']}
        rows={data.items.map((row) => ({
          key: JSON.stringify(row.filters),
          cells: [
            row.filters.join(' · '),
            display(row.searchCount),
            display(row.availableListings),
          ],
        }))}
      />
    </Card>
  );
}

export function Attribution({ data }: { data: AnalyticsAttributionReport }) {
  if (!data.items.length)
    return (
      <EmptyState
        title="No attributed campaigns in this period"
        description="Campaign activity appears when visitors allow marketing attribution."
      />
    );
  return (
    <Card>
      <h2 className="text-lg font-semibold">Campaign funnel</h2>
      <p className="mt-1 text-sm text-textMuted">
        Unique visitors and ordered actions within attributed sessions. Watchlisting is optional.
      </p>
      <Table
        title="Campaign funnel"
        headings={[
          'Campaign',
          'Visitors',
          'Searched',
          'Viewed',
          'Watchlisted',
          'Enquired',
          'Requested viewing',
        ]}
        rows={data.items.map((row) => ({
          key: JSON.stringify([row.campaign, row.source, row.medium]),
          cells: [
            <div key={row.campaign}>
              <div>{row.campaign}</div>
              <div className="text-xs text-textMuted">
                {[row.source, row.medium].filter(Boolean).join(' · ')}
              </div>
            </div>,
            display(row.visitors),
            display(row.searched),
            display(row.viewed),
            display(row.watchlisted),
            display(row.enquired),
            display(row.requestedViewing),
          ],
        }))}
      />
    </Card>
  );
}
