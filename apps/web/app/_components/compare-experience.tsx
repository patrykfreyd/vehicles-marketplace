'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@vehicles-marketplace/ui-web';
import {
  compareSuperlatives,
  comparisonBadges,
  comparisonSections,
  signalCompare,
} from '@vehicles-marketplace/utils';
import {
  comparisonIds,
  CompareResponseSchema,
  CompareVerdictResponseSchema,
  WEB_COMPARE_LIMIT,
  type CompareOrigin,
  type CompareVehicle,
  type CompareVerdict,
} from '@vehicles-marketplace/validation';
import { apiClient } from '../_lib/api-client';
import { track } from '../_lib/analytics';
import { useSession } from '../_lib/auth-client';
import { compareHref, useCompareSelection } from './compare-selection';

export function CompareExperience() {
  const rawIds = useSearchParams().get('ids') ?? '';
  const ids = useMemo(() => comparisonIds(rawIds), [rawIds]);
  const { setIds } = useCompareSelection();
  const [shareMessage, setShareMessage] = useState('');
  const [origin, setOrigin] = useState<CompareOrigin>();
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');

  useEffect(() => {
    setIds(ids);
  }, [ids, setIds]);

  function update(next: string[]) {
    setIds(next);
    setShareMessage('');
    window.history.replaceState(null, '', compareHref(next));
  }

  async function share() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setShareMessage('Comparison link copied.');
    } catch {
      setShareMessage('Copy the comparison link from the address bar.');
    }
  }

  function locate() {
    if (!navigator.geolocation) {
      setLocationError('Location is unavailable in this browser.');
      return;
    }
    setLocationError('');
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setOrigin({
          originLatitude: Math.round(coords.latitude * 100) / 100,
          originLongitude: Math.round(coords.longitude * 100) / 100,
        });
        setLocating(false);
      },
      () => {
        setLocationError('Could not get your location. Check browser permissions and try again.');
        setLocating(false);
      },
      { timeout: 10_000 },
    );
  }

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
      <Link href="/search" className="text-primary underline">
        Browse cars
      </Link>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold sm:text-4xl">Compare cars</h1>
          <p className="mt-2 text-sm text-textMuted">
            {ids.length} of {WEB_COMPARE_LIMIT} cars selected
          </p>
        </div>
        {ids.length >= 2 && (
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" loading={locating} onClick={locate}>
              {origin ? 'Update location' : 'Show distance from me'}
            </Button>
            <Button onClick={() => void share()}>Share comparison</Button>
          </div>
        )}
      </header>
      {locationError && <p role="alert">{locationError}</p>}
      {shareMessage && <p role="status">{shareMessage}</p>}
      {ids.length < 2 ? (
        <section className="space-y-3 rounded-xl border bg-surface p-6">
          <h2 className="text-xl font-semibold">Choose at least two cars</h2>
          <p>Use “Add to compare” on a search result or listing.</p>
          {ids.length === 1 && (
            <Button variant="secondary" onClick={() => update([])}>
              Remove selected car
            </Button>
          )}
        </section>
      ) : (
        <CompareResults key={ids.join(',')} ids={ids} origin={origin} onChange={update} />
      )}
    </main>
  );
}

function CompareResults({
  ids,
  origin,
  onChange,
}: {
  ids: string[];
  origin?: CompareOrigin;
  onChange: (ids: string[]) => void;
}) {
  const [vehicles, setVehicles] = useState<CompareVehicle[]>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const viewed = useRef(false);

  useEffect(() => {
    const abort = new AbortController();
    void (async () => {
      try {
        const result = await apiClient.GET('/api/v1/compare', {
          params: { query: { listingIds: ids.join(','), ...origin } },
          signal: abort.signal,
        });
        if (!result.response.ok) throw new Error();
        const { vehicles } = CompareResponseSchema.parse(result.data);
        if (abort.signal.aborted) return;
        setVehicles(vehicles);
        setError('');
        if (vehicles.length >= 2 && !viewed.current) {
          viewed.current = true;
          signalCompare({ type: 'COMPARE_VIEW', listingIds: vehicles.map((v) => v.listingId) });
          track('COMPARE_VIEW', { properties: { listingIds: vehicles.map((v) => v.listingId) } });
        }
      } catch {
        if (!abort.signal.aborted) setError('Could not load the comparison. Please try again.');
      }
    })();
    return () => abort.abort();
  }, [ids, origin, attempt]);

  if (!vehicles)
    return error ? (
      <div role="alert" className="space-y-2">
        <p>{error}</p>
        <Button
          variant="secondary"
          onClick={() => {
            setError('');
            setAttempt((a) => a + 1);
          }}
        >
          Retry
        </Button>
      </div>
    ) : (
      <p role="status">Loading comparison…</p>
    );

  const awards = compareSuperlatives(vehicles);
  const remove = (id: string) => onChange(ids.filter((item) => item !== id));
  return (
    <>
      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p>{error}</p>
          <Button
            variant="secondary"
            onClick={() => {
              setError('');
              setAttempt((a) => a + 1);
            }}
          >
            Retry
          </Button>
        </div>
      )}
      {vehicles.length < ids.length && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-surface p-4">
          <p>Some selected cars are no longer available.</p>
          <Button variant="secondary" onClick={() => onChange(vehicles.map((v) => v.listingId))}>
            Remove unavailable cars
          </Button>
        </div>
      )}
      {vehicles.length < 2 ? (
        <div className="space-y-3">
          {vehicles.map((v) => (
            <div key={v.listingId} className="flex items-center gap-3">
              <Link href={`/listings/${v.listingId}`} className="text-primary underline">
                {v.title}
              </Link>
              <Button size="sm" variant="ghost" onClick={() => remove(v.listingId)}>
                Remove
              </Button>
            </div>
          ))}
          <p>Browse cars to add to this comparison.</p>
        </div>
      ) : (
        <>
          <div
            className="max-h-[75vh] overflow-auto rounded-xl border"
            role="region"
            aria-label="Vehicle comparison table"
            tabIndex={0}
          >
            <table
              className="w-full border-separate border-spacing-0 text-left text-sm"
              style={{ minWidth: 172 + 176 * vehicles.length }}
            >
              <caption className="sr-only">
                Specifications, equipment and history of the selected cars
              </caption>
              <thead className="sticky top-0 z-10 bg-surface">
                <tr>
                  <th scope="col" className="w-44 border-b p-4 align-bottom">
                    Vehicle details
                  </th>
                  {vehicles.map((vehicle) => (
                    <th
                      key={vehicle.listingId}
                      scope="col"
                      className="min-w-44 space-y-2 border-b border-l p-4 align-top"
                    >
                      <Link
                        href={`/listings/${vehicle.listingId}`}
                        className="block text-base font-semibold hover:underline"
                      >
                        {vehicle.thumbnailUrl && (
                          <img
                            src={vehicle.thumbnailUrl}
                            alt=""
                            className="mb-2 aspect-[16/9] w-full max-w-52 rounded-lg object-cover"
                          />
                        )}
                        {vehicle.title}
                      </Link>
                      <div className="flex flex-wrap gap-1">
                        {comparisonBadges(awards, vehicle.listingId).map((badge) => (
                          <span
                            key={badge}
                            className="rounded-full border px-2 py-0.5 text-xs font-medium text-primary"
                          >
                            {badge}
                          </span>
                        ))}
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Remove ${vehicle.title} from comparison`}
                        onClick={() => remove(vehicle.listingId)}
                      >
                        Remove
                      </Button>
                    </th>
                  ))}
                </tr>
              </thead>
              {comparisonSections(vehicles).map(([heading, rows]) => (
                <tbody key={heading}>
                  <tr>
                    <th
                      scope="rowgroup"
                      colSpan={vehicles.length + 1}
                      className="border-y bg-surface px-4 py-2.5 font-semibold"
                    >
                      {heading}
                    </th>
                  </tr>
                  {rows.map(([label, display], index) => (
                    <tr key={`${label}-${index}`}>
                      <th scope="row" className="border-b px-4 py-2.5 font-medium">
                        {label}
                      </th>
                      {vehicles.map((v) => (
                        <td key={v.listingId} className="border-b border-l px-4 py-2.5">
                          {display(v)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
          {vehicles.length === ids.length && <OverallVerdict ids={ids} vehicles={vehicles} />}
        </>
      )}
    </>
  );
}

function OverallVerdict({ ids, vehicles }: { ids: string[]; vehicles: CompareVehicle[] }) {
  const { data: session, isPending } = useSession();
  const [verdict, setVerdict] = useState<CompareVerdict['bestOverall']>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const winner = vehicles.find((v) => v.listingId === verdict?.listingId);

  async function loadVerdict() {
    setBusy(true);
    setError('');
    try {
      const result = await apiClient.POST('/api/v1/compare/verdict', { body: { listingIds: ids } });
      if (!result.response.ok)
        throw new Error(
          result.response.status === 429
            ? 'Too many verdict requests. Try again in a minute.'
            : result.response.status === 404
              ? 'A selected car is no longer available. Reload the comparison.'
              : 'Could not get the AI verdict. Please try again.',
        );
      setVerdict(CompareVerdictResponseSchema.parse(result.data).bestOverall);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not get the AI verdict.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-xl border bg-surface p-5">
      <h2 className="text-xl font-semibold">AI best overall</h2>
      {winner && verdict ? (
        <div aria-live="polite">
          <Link
            className="font-semibold text-primary underline"
            href={`/listings/${winner.listingId}`}
          >
            {winner.title}
          </Link>
          <p className="mt-1">{verdict.reasoning}</p>
        </div>
      ) : (
        !isPending &&
        (!session ? (
          <p>
            <Link href="/login" className="underline">
              Log in
            </Link>{' '}
            to get an AI verdict.
          </p>
        ) : !session.user.emailVerified ? (
          <p>Verify your email to get an AI verdict.</p>
        ) : (
          <Button loading={busy} onClick={() => void loadVerdict()}>
            Get AI verdict
          </Button>
        ))
      )}
      {error && <p role="alert">{error}</p>}
      <p>
        For a recommendation based on your priorities, use{' '}
        <Link href="/car-finder" className="text-primary underline">
          AI Car Finder
        </Link>
        .
      </p>
    </section>
  );
}
