'use client';

import { PurchaseHistory } from './payments';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Button, Input } from '@vehicles-marketplace/ui-web';
import {
  coachActionLabels,
  competitorRows,
  draftTitle,
  funnelStages,
  performanceDate,
  scoreLabels,
  serviceHistoryOptions,
  timelineLabels,
  timelineMetrics,
  timelineSeries,
  useSellerCoachEditor,
  useSellerPerformance,
  type TimelineMetric,
} from '@vehicles-marketplace/advert-wizard';
import { money, priceAssessmentLabels } from '@vehicles-marketplace/utils';
import {
  FUNNEL_RANGES,
  ServiceHistoryTypeSchema,
  type CoachAction,
  type FunnelRange,
  type Listing,
  type ListingFunnel,
} from '@vehicles-marketplace/validation';
import { apiClient } from '../_lib/api-client';
import { useSession } from '../_lib/auth-client';
import { ListingPhotos } from './advert-wizard/photos';

const panel = 'space-y-4 rounded-xl border border-border bg-surface p-5 sm:p-6';
const heading = 'text-lg font-semibold';
const input = 'w-full rounded-md border border-border bg-background p-2';
const format = new Intl.NumberFormat('en-GB');

function LoadState({
  error,
  retry,
  children,
}: {
  error: string;
  retry: () => void;
  children: ReactNode;
}) {
  return error ? (
    <div className="space-y-2">
      <p role="alert">{error}</p>
      <Button variant="secondary" onClick={retry}>
        Retry
      </Button>
    </div>
  ) : (
    (children ?? <p role="status">Loading…</p>)
  );
}

export function SellerPerformancePage({ id }: { id: string }) {
  const session = useSession();
  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-8">
      <Link className="text-sm underline" href="/my-adverts">
        My Adverts
      </Link>
      {session.isPending ? (
        <p role="status">Loading account…</p>
      ) : session.data ? (
        <Dashboard
          key={`${session.data.user.id}:${id}`}
          id={id}
          verified={session.data.user.emailVerified}
        />
      ) : (
        <p>
          <Link className="underline" href="/login">
            Log in
          </Link>{' '}
          to see your advert performance.
        </p>
      )}
    </main>
  );
}

function Dashboard({ id, verified }: { id: string; verified: boolean }) {
  const { range, setRange, listing, funnel, score, competitors, coach, showCoach, requestCoach } =
    useSellerPerformance(apiClient, id);
  const [editing, setEditing] = useState<CoachAction>();
  const [notice, setNotice] = useState('');
  function saved() {
    setEditing(undefined);
    setNotice('Advert updated.');
    listing.reload();
    funnel.reload();
    score.reload();
    competitors.reload();
    if (showCoach) coach.reload();
  }
  return (
    <>
      <header>
        <h1 className="text-3xl font-semibold">
          {listing.data ? draftTitle(listing.data) : 'Advert performance'}
        </h1>
        {listing.data && (
          <p className="mt-1 text-sm text-textMuted">
            Advert performance · {listing.data.status.toLowerCase()}
          </p>
        )}
      </header>
      {listing.data && (
        <PurchaseHistory
          listingId={id}
          canManage={verified}
          live={listing.data.status === 'LIVE'}
        />
      )}
      <div className="grid items-start gap-5 lg:grid-cols-[1.2fr_1fr]">
        <section className={panel} aria-labelledby="funnel-heading">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="funnel-heading" className={heading}>
              Conversion funnel
            </h2>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Performance range">
              {FUNNEL_RANGES.map((item) => (
                <Button
                  key={item}
                  size="sm"
                  variant={range === item ? 'primary' : 'ghost'}
                  aria-pressed={range === item}
                  onClick={() => setRange(item)}
                >
                  {item === 'lifetime' ? 'Lifetime' : item}
                </Button>
              ))}
            </div>
          </div>
          <LoadState error={funnel.error} retry={funnel.reload}>
            {funnel.data && (
              <ol className="divide-y divide-border">
                {funnelStages(funnel.data).map(({ label, value, width }) => (
                  <li key={label} className="space-y-1.5 py-2">
                    <div className="flex items-center justify-between gap-3">
                      <span>{label}</span>
                      <strong className="tabular-nums">{format.format(value)}</strong>
                    </div>
                    <div className="h-1 rounded-full bg-border" aria-hidden="true">
                      <div className="h-full rounded-full bg-primary" style={{ width }} />
                    </div>
                  </li>
                ))}
                <li className="flex items-center justify-between gap-3 py-2">
                  <span>Sold</span>
                  <strong>{funnel.data.sold ? 'Yes' : '—'}</strong>
                </li>
              </ol>
            )}
          </LoadState>
          <p className="text-sm text-textMuted">
            Enquiries and viewing requests will appear when those features launch.
          </p>
        </section>
        <section className={panel} aria-labelledby="score-heading">
          <h2 id="score-heading" className={heading}>
            Advert Score
          </h2>
          <LoadState error={score.error} retry={score.reload}>
            {score.data && (
              <>
                <p className="text-4xl font-semibold tabular-nums">
                  {score.data.total}
                  <span className="text-lg text-textMuted"> / 100</span>
                </p>
                <dl className="grid grid-cols-[1fr_auto] gap-y-2 text-sm">
                  {(
                    Object.entries(score.data.breakdown) as [
                      keyof typeof scoreLabels,
                      number | null,
                    ][]
                  ).map(([key, value]) => (
                    <div className="contents" key={key}>
                      <dt>{scoreLabels[key]}</dt>
                      <dd className="font-semibold tabular-nums">{value ?? 'N/A'}</dd>
                    </div>
                  ))}
                </dl>
              </>
            )}
          </LoadState>
        </section>
      </div>
      {funnel.data && <PerformanceTimeline funnel={funnel.data} range={range} />}
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <section className={panel}>
          <h2 className={heading}>Competitor intelligence</h2>
          <LoadState error={competitors.error} retry={competitors.reload}>
            {competitors.data && (
              <>
                <p>
                  <strong>{format.format(competitors.data.activeComparableCount)}</strong>{' '}
                  comparable adverts currently on the market
                </p>
                <dl className="grid grid-cols-[1fr_auto] gap-y-2 text-sm">
                  {competitorRows(competitors.data).map(([label, value]) => (
                    <div key={label} className="contents">
                      <dt>{label}</dt>
                      <dd className="text-right font-semibold">{value}</dd>
                    </div>
                  ))}
                </dl>
                {competitors.data.marketMovements.since ? (
                  <div className="space-y-1 border-t border-border pt-3 text-sm">
                    <h3 className="font-semibold">
                      Market movements since{' '}
                      {performanceDate(competitors.data.marketMovements.since)}
                    </h3>
                    <p>
                      {competitors.data.marketMovements.listingsRemovedCount} comparable adverts
                      left the market
                    </p>
                    <p>{competitors.data.marketMovements.pricesReducedCount} asking prices fell</p>
                    <p>
                      Median asking price change{' '}
                      {competitors.data.marketMovements.medianPriceChangePence === null
                        ? '—'
                        : money(competitors.data.marketMovements.medianPriceChangePence, 'exact')}
                    </p>
                  </div>
                ) : (
                  <p className="text-sm text-textMuted">
                    Market changes will appear once a previous snapshot is available.
                  </p>
                )}
              </>
            )}
          </LoadState>
        </section>
        <section className={panel}>
          <h2 className={heading}>AI Seller Coach</h2>
          {!showCoach ? (
            <Button disabled={!score.data} onClick={requestCoach}>
              Get recommendations
            </Button>
          ) : (
            <LoadState error={coach.error} retry={requestCoach}>
              {coach.data && (
                <>
                  <p>{coach.data.diagnosis}</p>
                  {!coach.data.recommendations.length && (
                    <p className="text-sm text-textMuted">No changes suggested.</p>
                  )}
                  <ul className="space-y-3">
                    {coach.data.recommendations.map(({ actionType, text }) => (
                      <li key={actionType} className="space-y-2 border-t border-border pt-3">
                        <p>{text}</p>
                        {verified && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={!listing.data}
                            aria-pressed={editing === actionType}
                            onClick={() => {
                              setNotice('');
                              setEditing(actionType);
                            }}
                          >
                            {coachActionLabels[actionType]}
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                  {!verified && coach.data.recommendations.length > 0 && (
                    <p className="text-sm">Verify your email to edit your advert.</p>
                  )}
                </>
              )}
            </LoadState>
          )}
          {notice && <p role="status">{notice}</p>}
        </section>
      </div>
      {editing && listing.data && (
        <section className={panel} aria-label={coachActionLabels[editing]}>
          <div className="flex items-center justify-between gap-3">
            <h2 className={heading}>{coachActionLabels[editing]}</h2>
            <Button variant="ghost" size="sm" onClick={() => setEditing(undefined)}>
              Close
            </Button>
          </div>
          {editing === 'ADD_PHOTOS' || editing === 'CHANGE_COVER_PHOTO' ? (
            <ListingPhotos id={id} onPhotosChanged={score.reload} />
          ) : (
            <CoachEditor key={editing} listing={listing.data} type={editing} onSaved={saved} />
          )}
        </section>
      )}
    </>
  );
}

function PerformanceTimeline({ funnel, range }: { funnel: ListingFunnel; range: FunnelRange }) {
  const [metric, setMetric] = useState<TimelineMetric>('impressions');
  const series = timelineSeries(funnel.timeline, metric);
  const peak = Math.max(1, ...series.map((point) => point.value));
  const date = (iso: string) => performanceDate(iso, range === '24h');
  return (
    <section className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className={heading}>Performance over time</h2>
        <select
          className="rounded-md border border-border bg-background p-2 text-sm"
          aria-label="Timeline metric"
          value={metric}
          onChange={(event) => setMetric(event.target.value as TimelineMetric)}
        >
          {timelineMetrics.map((key) => (
            <option key={key} value={key}>
              {timelineLabels[key]}
            </option>
          ))}
        </select>
      </div>
      <div className="flex h-28 items-end gap-1 border-b border-border" aria-hidden="true">
        {series.map((point) => (
          <div
            key={point.start}
            className="min-w-0 flex-1 rounded-t-sm bg-primary"
            style={{ height: `${(point.value / peak) * 100}%` }}
            title={`${date(point.start)} · ${format.format(point.value)}`}
          />
        ))}
      </div>
      <div className="flex justify-between text-xs text-textMuted" aria-hidden="true">
        {series[0] && <span>{date(series[0].start)}</span>}{' '}
        {series.at(-1) && <span>{date(series.at(-1)!.end)}</span>}
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer">Show data</summary>
        <dl className="mt-2 grid grid-cols-[1fr_auto] gap-2">
          {series.map(({ start, end, value }) => (
            <div key={start} className="contents">
              <dt>
                {date(start)}
                {end !== start && ` – ${date(end)}`}
              </dt>
              <dd>{format.format(value)}</dd>
            </div>
          ))}
        </dl>
      </details>
      {funnel.priceChanges.length > 0 && (
        <ul className="space-y-1 text-sm">
          {funnel.priceChanges.map(({ changedAt, changePence }, index) => (
            <li key={`${changedAt}:${index}`}>
              {date(changedAt)} · Price {changePence < 0 ? 'reduced' : 'increased'} by{' '}
              {money(Math.abs(changePence), 'exact')}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function CoachEditor({
  listing,
  type,
  onSaved,
}: {
  listing: Listing;
  type: CoachAction;
  onSaved: () => void;
}) {
  const editor = useSellerCoachEditor(apiClient, listing, onSaved);
  return (
    <div className="max-w-xl space-y-3">
      {type === 'REVIEW_PRICE' && (
        <>
          <label className="block space-y-1">
            Candidate price (£)
            <Input
              inputMode="decimal"
              value={editor.price}
              onChange={(event) => editor.changePrice(event.target.value)}
            />
          </label>
          <Button
            disabled={editor.busy || !editor.validPrice}
            onClick={() => void editor.simulate()}
          >
            Simulate price
          </Button>
          {editor.simulation && (
            <div className="space-y-2">
              <p>
                {priceAssessmentLabels[editor.simulation.assessment.assessment]} ·{' '}
                {editor.simulation.assessment.comparableCount} comparables
              </p>
              {editor.simulation.recommendedPricePence !== null && (
                <p>Market estimate {money(editor.simulation.recommendedPricePence)}</p>
              )}
              <Button
                variant="secondary"
                disabled={editor.busy}
                onClick={() => void editor.savePrice()}
              >
                Save asking price
              </Button>
            </div>
          )}
        </>
      )}
      {type === 'IMPROVE_DESCRIPTION' && (
        <>
          <Button
            variant="secondary"
            disabled={editor.busy}
            onClick={() => void editor.regenerate()}
          >
            Generate new copy
          </Button>
          <label className="block space-y-1">
            Title
            <Input
              value={editor.title}
              maxLength={160}
              onChange={(event) => editor.setTitle(event.target.value)}
            />
          </label>
          <label className="block space-y-1">
            Description
            <textarea
              className={input}
              rows={6}
              value={editor.description}
              maxLength={10000}
              onChange={(event) => editor.setDescription(event.target.value)}
            />
          </label>
          <Button
            disabled={editor.busy || !editor.validDescription}
            onClick={() => void editor.saveDescription()}
          >
            Save description
          </Button>
        </>
      )}
      {type === 'COMPLETE_SPECIFICATION' && (
        <>
          <label className="block space-y-1">
            Service history
            <select
              className={input}
              value={editor.serviceHistory ?? ''}
              onChange={(event) =>
                editor.setServiceHistory(ServiceHistoryTypeSchema.parse(event.target.value))
              }
            >
              <option value="" disabled>
                Select service history
              </option>
              {serviceHistoryOptions.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <Button
            disabled={editor.busy || !editor.serviceHistory || editor.serviceHistory === 'UNKNOWN'}
            onClick={() => void editor.saveHistory()}
          >
            Save service history
          </Button>
        </>
      )}
      {editor.error && <p role="alert">{editor.error}</p>}
    </div>
  );
}
