'use client';
import { useState, type ReactNode } from 'react';
import { VEHICLE_DETAIL_TABS, type VehicleDetailResponse } from '@vehicles-marketplace/validation';
import {
  detailSections,
  money,
  priceAssessmentBasis,
  priceAssessmentLabels,
  priceAssessmentRange,
  type PhotoGroup,
} from '@vehicles-marketplace/utils';
import { PhotoViewer } from './photo-viewer';
import { Button } from './button';
import { Badge } from './badge';
import { Input } from './input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from './tabs';
import { SpecRows } from './spec-rows';

export function VehicleDetail({
  detail: d,
  verified,
  onAsk,
  compareAction,
  savedAction,
  onPhotoView,
  onSectionView,
  messageAction,
  preview = false,
}: {
  detail: VehicleDetailResponse;
  verified: boolean;
  onAsk?: (question: string) => Promise<string>;
  compareAction?: ReactNode;
  savedAction?: ReactNode;
  onPhotoView?: (group: PhotoGroup, position: number) => void;
  onSectionView?: (section: string) => void;
  messageAction?: ReactNode;
  preview?: boolean;
}) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const sections = detailSections(
    preview ? { ...d, listing: { ...d.listing, status: 'LIVE' } } : d,
  );
  const canAsk = verified && !!onAsk && !preview;
  const assessment = d.priceAssessment;
  const range = priceAssessmentRange(assessment);
  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]">
        <PhotoViewer key={d.listing.id} media={d.media} onPhotoView={onPhotoView} />
        <aside className="space-y-4 rounded-xl border p-6">
          <p className="text-sm text-textMuted">
            {preview ? 'LIVE' : d.listing.status} ·{' '}
            {d.listing.locationPostcodeArea ?? 'Location not supplied'}
          </p>
          <h1 className="text-3xl font-semibold">
            {d.listing.title ?? `${d.make?.name ?? ''} ${d.derivative?.name ?? 'Vehicle'}`}
          </h1>
          {d.vehicle.verifiedVehicle && (
            <div className="space-y-1">
              <Badge variant="success">Verified Vehicle</Badge>
              <p className="text-sm text-textMuted">
                The badge covers registration and MOT mileage. A provenance report covers finance,
                theft and insurance write-offs.
              </p>
            </div>
          )}
          <p className="text-3xl font-bold">{money(d.listing.pricePence)}</p>
          <p>
            {d.vehicle.mileageMiles.toLocaleString('en-GB')} miles ·{' '}
            {d.derivative?.fuel ?? 'Fuel not recorded'}
          </p>
          {assessment && range ? (
            <div className="space-y-1 rounded-lg bg-surface p-4">
              <strong>{priceAssessmentLabels[assessment.assessment]}</strong>
              <p>Estimated market range {range}</p>
              <p className="text-sm">Based on {priceAssessmentBasis(assessment)}.</p>
            </div>
          ) : (
            <p>There are too few comparable listings to estimate a market range.</p>
          )}
          <p>
            {d.sellerSummary.displayName} ·{' '}
            {d.sellerSummary.type === 'DEALER' ? 'Trade seller' : 'Private seller'}
          </p>
          {d.sellerSummary.verifiedSeller && (
            <Badge
              variant="success"
              title={
                d.sellerSummary.dealerId
                  ? 'Companies House name and active status confirmed'
                  : 'Email and phone confirmed'
              }
            >
              Verified Seller
            </Badge>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {savedAction ?? (
              <>
                <Button disabled variant="secondary">
                  Like
                </Button>
                <Button disabled variant="secondary">
                  Watch
                </Button>
              </>
            )}
            {compareAction}
          </div>
          {messageAction}
        </aside>
      </div>
      <Tabs defaultValue="Overview" onValueChange={onSectionView}>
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
            <SpecRows rows={sections[tab]!} />
          </TabsContent>
        ))}
      </Tabs>
      <section className="space-y-3 rounded-xl border p-5" aria-label="Ask AI about this car">
        <h2 className="text-xl font-semibold">Ask AI about this car</h2>
        <p>
          Answers use this listing’s recorded facts. General engine advice is labelled separately.
        </p>
        {preview && <p>Buyers can ask questions once the advert is live.</p>}
        {!preview && !verified && <p>Sign in with a verified email to ask a question.</p>}
        <form
          className="flex flex-wrap gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!canAsk || !onAsk || busy || !question.trim()) return;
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
            disabled={!canAsk || busy}
            placeholder="Does it have full service history?"
          />
          <Button type="submit" loading={busy} disabled={!canAsk || !question.trim()}>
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
