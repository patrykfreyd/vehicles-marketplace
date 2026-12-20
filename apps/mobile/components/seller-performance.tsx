import { useState, type ReactNode } from 'react';
import { PurchaseHistory } from './payments';
import { Link, Stack } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { Button, Input, Select, rnStyle, useTheme } from '@vehicles-marketplace/ui-mobile';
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
import { apiClient } from '../lib/api-client';
import { useSession } from '../lib/auth-client';
import { ListingPhotos } from './advert-wizard/photos';
import { Alert, Copy, Panel } from './advert-wizard/shared';

const format = new Intl.NumberFormat('en-GB');
const buttonRow = rnStyle({ flexDirection: 'row', flexWrap: 'wrap', gap: 6 });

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
    <>
      <Alert>{error}</Alert>
      <Button variant="secondary" onPress={retry}>
        Retry
      </Button>
    </>
  ) : (
    (children ?? <Copy>Loading…</Copy>)
  );
}

function MetricRow({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={rnStyle({ flexDirection: 'row', justifyContent: 'space-between', gap: 10 })}>
      <Copy>{label}</Copy>
      <Copy>{value}</Copy>
    </View>
  );
}

export function SellerPerformanceScreen({ id }: { id: string }) {
  const session = useSession();
  const { tokens } = useTheme();
  return (
    <ScrollView
      style={rnStyle({ backgroundColor: tokens.background })}
      contentContainerStyle={rnStyle({ padding: 16, gap: 16, paddingBottom: 40 })}
      keyboardShouldPersistTaps="handled"
    >
      <Stack.Screen options={{ title: 'Advert performance' }} />
      {session.isPending ? (
        <Copy>Loading account…</Copy>
      ) : session.data ? (
        <Dashboard
          key={`${session.data.user.id}:${id}`}
          id={id}
          verified={session.data.user.emailVerified}
        />
      ) : (
        <Copy>
          <Link href="/login">Log in</Link> to see your advert performance.
        </Copy>
      )}
    </ScrollView>
  );
}

function Dashboard({ id, verified }: { id: string; verified: boolean }) {
  const { tokens } = useTheme();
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
      {listing.data && <Copy kind="title">{draftTitle(listing.data)}</Copy>}
      {listing.data && (
        <PurchaseHistory
          listingId={id}
          canManage={verified}
          live={listing.data.status === 'LIVE'}
        />
      )}
      <Panel>
        <Copy kind="heading">Conversion funnel</Copy>
        <View style={buttonRow}>
          {FUNNEL_RANGES.map((item) => (
            <Button
              key={item}
              variant={range === item ? 'primary' : 'ghost'}
              accessibilityState={{ selected: range === item }}
              onPress={() => setRange(item)}
            >
              {item === 'lifetime' ? 'Lifetime' : item}
            </Button>
          ))}
        </View>
        <LoadState error={funnel.error} retry={funnel.reload}>
          {funnel.data && (
            <>
              {funnelStages(funnel.data).map(({ label, value, width }) => (
                <View key={label} style={rnStyle({ gap: 4 })}>
                  <MetricRow label={label} value={format.format(value)} />
                  <View
                    style={rnStyle({ height: 3, backgroundColor: tokens.border, borderRadius: 4 })}
                  >
                    <View
                      style={rnStyle({
                        width,
                        height: 3,
                        backgroundColor: tokens.primary,
                        borderRadius: 4,
                      })}
                    />
                  </View>
                </View>
              ))}
              <MetricRow label="Sold" value={funnel.data.sold ? 'Yes' : '—'} />
            </>
          )}
        </LoadState>
        <Copy kind="muted">
          Enquiries and viewing requests will appear when those features launch.
        </Copy>
      </Panel>
      <Panel>
        <Copy kind="heading">Advert Score</Copy>
        <LoadState error={score.error} retry={score.reload}>
          {score.data && (
            <>
              <Copy kind="title">{score.data.total} / 100</Copy>
              {(
                Object.entries(score.data.breakdown) as [keyof typeof scoreLabels, number | null][]
              ).map(([key, value]) => (
                <MetricRow key={key} label={scoreLabels[key]} value={value ?? 'N/A'} />
              ))}
            </>
          )}
        </LoadState>
      </Panel>
      {funnel.data && <PerformanceTimeline funnel={funnel.data} range={range} />}
      <Panel>
        <Copy kind="heading">Competitor intelligence</Copy>
        <LoadState error={competitors.error} retry={competitors.reload}>
          {competitors.data && (
            <>
              <Copy>
                {format.format(competitors.data.activeComparableCount)} comparable adverts currently
                on the market
              </Copy>
              {competitorRows(competitors.data).map(([label, value]) => (
                <MetricRow key={label} label={label} value={value} />
              ))}
              {competitors.data.marketMovements.since ? (
                <>
                  <Copy kind="heading">
                    Market movements since {performanceDate(competitors.data.marketMovements.since)}
                  </Copy>
                  <MetricRow
                    label="Adverts left the market"
                    value={competitors.data.marketMovements.listingsRemovedCount ?? '—'}
                  />
                  <MetricRow
                    label="Asking prices fell"
                    value={competitors.data.marketMovements.pricesReducedCount ?? '—'}
                  />
                  <MetricRow
                    label="Median asking price change"
                    value={
                      competitors.data.marketMovements.medianPriceChangePence === null
                        ? '—'
                        : money(competitors.data.marketMovements.medianPriceChangePence, 'exact')
                    }
                  />
                </>
              ) : (
                <Copy kind="muted">
                  Market changes will appear once a previous snapshot is available.
                </Copy>
              )}
            </>
          )}
        </LoadState>
      </Panel>
      <Panel>
        <Copy kind="heading">AI Seller Coach</Copy>
        {!showCoach ? (
          <Button disabled={!score.data} onPress={requestCoach}>
            Get recommendations
          </Button>
        ) : (
          <LoadState error={coach.error} retry={requestCoach}>
            {coach.data && (
              <>
                <Copy>{coach.data.diagnosis}</Copy>
                {!coach.data.recommendations.length && (
                  <Copy kind="muted">No changes suggested.</Copy>
                )}
                {coach.data.recommendations.map(({ text, actionType }) => (
                  <View key={actionType} style={rnStyle({ gap: 6 })}>
                    <Copy>{text}</Copy>
                    {verified && (
                      <Button
                        variant="secondary"
                        disabled={!listing.data}
                        accessibilityState={{ selected: editing === actionType }}
                        onPress={() => {
                          setNotice('');
                          setEditing(actionType);
                        }}
                      >
                        {coachActionLabels[actionType]}
                      </Button>
                    )}
                  </View>
                ))}
                {!verified && coach.data.recommendations.length > 0 && (
                  <Copy>Verify your email to edit your advert.</Copy>
                )}
              </>
            )}
          </LoadState>
        )}
        {notice && <Copy>{notice}</Copy>}
      </Panel>
      {editing && listing.data && (
        <Panel>
          <Copy kind="heading">{coachActionLabels[editing]}</Copy>
          {editing === 'ADD_PHOTOS' || editing === 'CHANGE_COVER_PHOTO' ? (
            <ListingPhotos id={id} onPhotosChanged={score.reload} />
          ) : (
            <CoachEditor key={editing} listing={listing.data} type={editing} onSaved={saved} />
          )}
          <Button variant="ghost" onPress={() => setEditing(undefined)}>
            Close
          </Button>
        </Panel>
      )}
    </>
  );
}

function PerformanceTimeline({ funnel, range }: { funnel: ListingFunnel; range: FunnelRange }) {
  const { tokens } = useTheme();
  const [metric, setMetric] = useState<TimelineMetric>('impressions');
  const [showData, setShowData] = useState(false);
  const series = timelineSeries(funnel.timeline, metric);
  const peak = Math.max(1, ...series.map(({ value }) => value));
  const date = (iso: string) => performanceDate(iso, range === '24h');
  return (
    <Panel>
      <Copy kind="heading">Performance over time</Copy>
      <Select
        label="Timeline metric"
        options={timelineMetrics.map((key) => ({ value: key, label: timelineLabels[key] }))}
        value={metric}
        onValueChange={(value) => setMetric(value as TimelineMetric)}
      />
      <View
        style={rnStyle({
          height: 90,
          flexDirection: 'row',
          alignItems: 'flex-end',
          gap: 2,
          borderBottomWidth: 1,
          borderBottomColor: tokens.border,
        })}
      >
        {series.map(({ start, value }) => (
          <View
            key={start}
            style={rnStyle({
              flex: 1,
              height: (value / peak) * 90,
              backgroundColor: tokens.primary,
              borderTopLeftRadius: 2,
              borderTopRightRadius: 2,
            })}
          />
        ))}
      </View>
      {series[0] && <MetricRow label={date(series[0].start)} value={date(series.at(-1)!.end)} />}
      <Button
        variant="ghost"
        accessibilityState={{ expanded: showData }}
        onPress={() => setShowData(!showData)}
      >
        {showData ? 'Hide data' : 'Show data'}
      </Button>
      {showData &&
        series.map(({ start, end, value }) => (
          <MetricRow
            key={start}
            label={`${date(start)}${end === start ? '' : ` – ${date(end)}`}`}
            value={format.format(value)}
          />
        ))}
      {funnel.priceChanges.map(({ changedAt, changePence }, index) => (
        <Copy key={`${changedAt}:${index}`}>
          {date(changedAt)} · Price {changePence < 0 ? 'reduced' : 'increased'} by{' '}
          {money(Math.abs(changePence), 'exact')}
        </Copy>
      ))}
    </Panel>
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
    <>
      {type === 'REVIEW_PRICE' && (
        <>
          <Copy>Candidate price (£)</Copy>
          <Input
            accessibilityLabel="Candidate price in pounds"
            keyboardType="decimal-pad"
            value={editor.price}
            onChangeText={editor.changePrice}
          />
          <Button
            disabled={editor.busy || !editor.validPrice}
            onPress={() => void editor.simulate()}
          >
            Simulate price
          </Button>
          {editor.simulation && (
            <>
              <Copy>
                {priceAssessmentLabels[editor.simulation.assessment.assessment]} ·{' '}
                {editor.simulation.assessment.comparableCount} comparables
              </Copy>
              {editor.simulation.recommendedPricePence !== null && (
                <Copy>Market estimate {money(editor.simulation.recommendedPricePence)}</Copy>
              )}
              <Button
                variant="secondary"
                disabled={editor.busy}
                onPress={() => void editor.savePrice()}
              >
                Save asking price
              </Button>
            </>
          )}
        </>
      )}
      {type === 'IMPROVE_DESCRIPTION' && (
        <>
          <Button
            variant="secondary"
            disabled={editor.busy}
            onPress={() => void editor.regenerate()}
          >
            Generate new copy
          </Button>
          <Copy>Title</Copy>
          <Input
            accessibilityLabel="Title"
            value={editor.title}
            maxLength={160}
            onChangeText={editor.setTitle}
          />
          <Copy>Description</Copy>
          <Input
            accessibilityLabel="Description"
            multiline
            value={editor.description}
            maxLength={10000}
            onChangeText={editor.setDescription}
          />
          <Button
            disabled={editor.busy || !editor.validDescription}
            onPress={() => void editor.saveDescription()}
          >
            Save description
          </Button>
        </>
      )}
      {type === 'COMPLETE_SPECIFICATION' && (
        <>
          <Select
            label="Service history"
            options={[...serviceHistoryOptions]}
            value={editor.serviceHistory ?? undefined}
            onValueChange={(value) =>
              editor.setServiceHistory(ServiceHistoryTypeSchema.parse(value))
            }
          />
          <Button
            disabled={editor.busy || !editor.serviceHistory || editor.serviceHistory === 'UNKNOWN'}
            onPress={() => void editor.saveHistory()}
          >
            Save service history
          </Button>
        </>
      )}
      <Alert>{editor.error}</Alert>
    </>
  );
}
