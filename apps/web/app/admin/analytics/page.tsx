'use client';

import { useEffect, useState, type ReactNode } from 'react';
import {
  Card,
  EmptyState,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@vehicles-marketplace/ui-web';
import type {
  AnalyticsAttributionReport,
  AnalyticsDailyReport,
  AnalyticsDemandReport,
  AnalyticsReportQuery,
} from '@vehicles-marketplace/validation';
import { apiClient } from '../../_lib/api-client';
import { Overview, SearchReport, CatalogueReport, DemandGap, Attribution } from './reports';

type State<T> = { query: AnalyticsReportQuery } & ({ data: T } | { error: true });
type Report = 'overview' | 'search' | 'catalogue' | 'demand-gap' | 'attribution';

const selectClass = 'h-10 rounded-md border border-border bg-surface px-3 text-sm text-text';
const dimensions = {
  all: 'All activity',
  make: 'Make',
  model: 'Model',
  generation: 'Generation',
  region: 'Listing postcode area',
  platform: 'Platform',
  device: 'Device',
};
const tabs = [
  ['overview', 'Overview'],
  ['search', 'Search'],
  ['demand-gap', 'Demand Gap'],
  ['catalogue', 'Catalogue'],
  ['attribution', 'Marketing Attribution'],
] as const;

function ReportState<T>({
  result,
  render,
  retry,
}: {
  result: State<T> | undefined;
  render: (data: T) => ReactNode;
  retry: () => void;
}) {
  if (!result)
    return (
      <div role="status">
        <span className="sr-only">Loading report</span>
        <Skeleton className="h-48 w-full" />
      </div>
    );
  if ('error' in result)
    return (
      <Card>
        <p role="alert">The report could not be loaded.</p>
        <button type="button" className="mt-3 underline" onClick={retry}>
          Try again
        </button>
      </Card>
    );
  return render(result.data);
}

function AnalyticsReports({
  query,
  report,
  onChange,
}: {
  query: AnalyticsReportQuery;
  report: Report;
  onChange: (query: AnalyticsReportQuery) => void;
}) {
  const [daily, setDaily] = useState<State<AnalyticsDailyReport>>();
  const [demand, setDemand] = useState<State<AnalyticsDemandReport>>();
  const [marketing, setMarketing] = useState<State<AnalyticsAttributionReport>>();
  const [dailyAttempt, setDailyAttempt] = useState(0);
  const [reportAttempt, setReportAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    apiClient
      .GET('/api/v1/admin/analytics/daily', { params: { query }, signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setDaily(data ? { query, data } : { query, error: true });
      })
      .catch(() => {
        if (!controller.signal.aborted) setDaily({ query, error: true });
      });
    return () => controller.abort();
  }, [query, dailyAttempt]);

  useEffect(() => {
    if (report !== 'attribution' && (report !== 'demand-gap' || query.dimension === 'region'))
      return;
    const controller = new AbortController();
    const failed = () => {
      if (controller.signal.aborted) return;
      if (report === 'demand-gap') setDemand({ query, error: true });
      else setMarketing({ query, error: true });
    };
    const params = { params: { query }, signal: controller.signal };
    if (report === 'demand-gap') {
      apiClient
        .GET('/api/v1/admin/analytics/demand-gap', params)
        .then(({ data }) => {
          if (!controller.signal.aborted)
            setDemand(data ? { query, data } : { query, error: true });
        })
        .catch(failed);
    } else {
      apiClient
        .GET('/api/v1/admin/analytics/attribution', params)
        .then(({ data }) => {
          if (!controller.signal.aborted)
            setMarketing(data ? { query, data } : { query, error: true });
        })
        .catch(failed);
    }
    return () => controller.abort();
  }, [query, report, reportAttempt]);

  const data = daily && 'data' in daily ? daily.data : undefined;
  const dailyResult = daily?.query === query ? daily : undefined;
  const retryDaily = () => {
    setDaily(undefined);
    setDailyAttempt((attempt) => attempt + 1);
  };
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm font-medium">
          Date range
          <select
            className={selectClass}
            value={query.days}
            onChange={(event) =>
              onChange({
                ...query,
                days: event.target.value as AnalyticsReportQuery['days'],
              })
            }
          >
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </select>
        </label>
        <label className="grid min-w-0 gap-1 text-sm font-medium">
          Filter
          <select
            className={selectClass + ' max-w-full'}
            value={JSON.stringify([query.dimension, query.value ?? ''])}
            onChange={(event) => {
              const [dimension, value] = JSON.parse(event.target.value) as [
                AnalyticsReportQuery['dimension'],
                string,
              ];
              onChange({ ...query, dimension, value: value || undefined });
            }}
          >
            <option value='["all",""]'>All activity</option>
            {((query.dimension === 'region' && report === 'demand-gap') ||
              !data?.filters.some(
                (item) => item.dimension === query.dimension && item.value === query.value,
              )) &&
              query.value && (
                <option value={JSON.stringify([query.dimension, query.value])}>
                  {query.value}
                </option>
              )}
            {Object.entries(dimensions)
              .filter(([key]) => key !== 'all' && (key !== 'region' || report !== 'demand-gap'))
              .map(([dimension, label]) => {
                const options = data?.filters.filter((item) => item.dimension === dimension) ?? [];
                return options.length ? (
                  <optgroup key={dimension} label={label}>
                    {options.map((item) => (
                      <option key={item.value} value={JSON.stringify([item.dimension, item.value])}>
                        {item.label}
                      </option>
                    ))}
                  </optgroup>
                ) : null;
              })}
          </select>
        </label>
        {data?.lastAggregatedDate && (
          <p className="pb-2 text-sm text-textMuted">
            Daily data through {data.lastAggregatedDate} UTC
          </p>
        )}
      </div>
      <TabsContent value="overview">
        <ReportState
          result={dailyResult}
          retry={retryDaily}
          render={(rows) =>
            rows.overview.length ? (
              <Overview data={rows.overview} />
            ) : (
              <EmptyState
                title="No daily metrics for this period"
                description="The nightly rollup runs at 01:15 UTC."
              />
            )
          }
        />
      </TabsContent>
      <TabsContent value="search">
        <ReportState
          result={dailyResult}
          retry={retryDaily}
          render={(rows) => <SearchReport data={rows.search} />}
        />
      </TabsContent>
      <TabsContent value="catalogue">
        <ReportState
          result={dailyResult}
          retry={retryDaily}
          render={(rows) => <CatalogueReport data={rows.catalogue} />}
        />
      </TabsContent>
      <TabsContent value="demand-gap">
        {query.dimension === 'region' ? (
          <EmptyState
            title="Choose a different filter for Demand Gap"
            description="Zero-result searches have no listing postcode area."
          />
        ) : (
          <ReportState
            result={demand?.query === query ? demand : undefined}
            retry={() => {
              setDemand(undefined);
              setReportAttempt((attempt) => attempt + 1);
            }}
            render={(rows) => <DemandGap data={rows} />}
          />
        )}
      </TabsContent>
      <TabsContent value="attribution">
        <ReportState
          result={marketing?.query === query ? marketing : undefined}
          retry={() => {
            setMarketing(undefined);
            setReportAttempt((attempt) => attempt + 1);
          }}
          render={(rows) => <Attribution data={rows} />}
        />
      </TabsContent>
    </>
  );
}

export default function AnalyticsPage() {
  const [report, setReport] = useState<Report>('overview');
  const [query, setQuery] = useState<AnalyticsReportQuery>({ days: '90', dimension: 'all' });
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold text-text">Marketplace analytics</h1>
      <Tabs
        className="space-y-5"
        value={report}
        onValueChange={(value) => setReport(value as Report)}
      >
        <TabsList aria-label="Analytics reports" className="h-auto flex-wrap">
          {tabs.map(([value, title]) => (
            <TabsTrigger key={value} value={value}>
              {title}
            </TabsTrigger>
          ))}
        </TabsList>
        <AnalyticsReports query={query} report={report} onChange={setQuery} />
      </Tabs>
    </div>
  );
}
