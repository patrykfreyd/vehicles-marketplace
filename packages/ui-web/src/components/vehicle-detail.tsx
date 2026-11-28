'use client';
import { useState } from 'react';
import { VEHICLE_DETAIL_TABS, type VehicleDetailResponse } from '@vehicles-marketplace/validation';
import { detailSections, money } from '@vehicles-marketplace/utils';
import { PhotoViewer } from './photo-viewer';
import { Button } from './button';
import { Input } from './input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from './tabs';

export function VehicleDetail({
  detail: d,
  verified,
  onAsk,
}: {
  detail: VehicleDetailResponse;
  verified: boolean;
  onAsk: (question: string) => Promise<string>;
}) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const sections = detailSections(d);
  const assessment = d.priceAssessment;
  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]">
        <PhotoViewer key={d.listing.id} media={d.media} />
        <aside className="space-y-4 rounded-xl border p-6">
          <p className="text-sm text-textMuted">
            {d.listing.status} · {d.listing.locationPostcodeArea ?? 'Location not supplied'}
          </p>
          <h1 className="text-3xl font-semibold">
            {d.listing.title ?? `${d.make?.name ?? ''} ${d.derivative?.name ?? 'Vehicle'}`}
          </h1>
          <p className="text-3xl font-bold">{money(d.listing.pricePence)}</p>
          <p>
            {d.vehicle.mileageMiles.toLocaleString('en-GB')} miles ·{' '}
            {d.derivative?.fuel ?? 'Fuel not recorded'}
          </p>
          {assessment ? (
            <div className="space-y-1 rounded-lg bg-surface p-4">
              <strong>{assessment.assessment.replaceAll('_', ' ')}</strong>
              <p>
                Provisional market range: {money(assessment.marketRangeLowPence)}–
                {money(assessment.marketRangeHighPence)}
              </p>
              <p className="text-sm">
                Based on {assessment.comparableCount} advertised comparables, within one
                registration year and 15,000 miles. This is not a valuation.
              </p>
            </div>
          ) : (
            <p>Not enough comparable listings for a provisional price assessment.</p>
          )}
          <p>
            {d.sellerSummary.displayName} ·{' '}
            {d.sellerSummary.type === 'DEALER' ? 'Trade seller' : 'Private seller'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button disabled variant="secondary" title="Available in a future update">
              Like
            </Button>
            <Button disabled variant="secondary" title="Available in a future update">
              Watch
            </Button>
            <Button disabled variant="secondary" title="Available in a future update">
              Compare
            </Button>
          </div>
        </aside>
      </div>
      <Tabs defaultValue="Overview">
        <div className="overflow-x-auto">
          <TabsList aria-label="Vehicle detail sections">
            {VEHICLE_DETAIL_TABS.map((tab) => (
              <TabsTrigger key={tab} value={tab}>
                {tab}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {VEHICLE_DETAIL_TABS.map((tab) => (
          <TabsContent key={tab} value={tab}>
            <h2 className="mb-4 text-xl font-semibold">{tab}</h2>
            <dl className="divide-y">
              {sections[tab]!.map(([label, value], i) => (
                <div key={`${label}-${i}`} className="grid gap-2 py-3 sm:grid-cols-[220px_1fr]">
                  <dt className="font-medium">{label}</dt>
                  <dd className="whitespace-pre-line">{value}</dd>
                </div>
              ))}
            </dl>
          </TabsContent>
        ))}
      </Tabs>
      <section className="space-y-3 rounded-xl border p-5" aria-label="Ask AI about this car">
        <h2 className="text-xl font-semibold">Ask AI about this car</h2>
        <p>
          Answers use this listing’s recorded facts. General engine advice is labelled separately.
        </p>
        {!verified && <p>Sign in with a verified email to ask a question.</p>}
        <form
          className="flex flex-wrap gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!verified || busy || !question.trim()) return;
            setBusy(true);
            setAnswer('');
            try {
              setAnswer(await onAsk(question.trim()));
            } catch (error) {
              setAnswer(
                error instanceof Error ? error.message : 'AI is unavailable. Please try again.',
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="sr-only" htmlFor="vehicle-question">
            Question about this car
          </label>
          <Input
            className="min-w-60 flex-1"
            id="vehicle-question"
            maxLength={1000}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={!verified || busy}
            placeholder="Does it have full service history?"
          />
          <Button type="submit" loading={busy} disabled={!verified || !question.trim()}>
            Ask AI
          </Button>
        </form>
        <p className="whitespace-pre-line" aria-live="polite">
          {answer}
        </p>
      </section>
    </div>
  );
}
