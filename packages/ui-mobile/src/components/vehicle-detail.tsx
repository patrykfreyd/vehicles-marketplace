import { useState, type ReactNode } from 'react';
import { ScrollView, Text, View } from 'react-native';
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
import { Input } from './input';
import { rnStyle } from '../lib/rn-style';
import { useTheme } from '../theme/theme-provider';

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
  const { tokens } = useTheme();
  const [tab, setTab] = useState<string>('Overview');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const sections = detailSections(
    preview ? { ...d, listing: { ...d.listing, status: 'LIVE' } } : d,
  );
  const canAsk = verified && !!onAsk && !preview;
  const text = rnStyle({ color: tokens.text });
  const heading = rnStyle({ color: tokens.text, fontSize: 22, fontWeight: '600' });
  const assessment = d.priceAssessment;
  const range = priceAssessmentRange(assessment);
  return (
    <View style={rnStyle({ gap: 18 })}>
      <PhotoViewer key={d.listing.id} media={d.media} onPhotoView={onPhotoView} />
      <Text accessibilityRole="header" style={heading}>
        {d.listing.title ?? `${d.make?.name ?? ''} ${d.derivative?.name ?? 'Vehicle'}`}
      </Text>
      {d.vehicle.verifiedVehicle && (
        <View>
          <Text style={text}>✓ Verified Vehicle</Text>
          <Text style={text}>
            The badge covers registration and MOT mileage. A provenance report covers finance, theft
            and insurance write-offs.
          </Text>
        </View>
      )}
      <Text style={heading}>{money(d.listing.pricePence)}</Text>
      <Text style={text}>
        {preview ? 'LIVE' : d.listing.status} · {d.vehicle.mileageMiles.toLocaleString('en-GB')}{' '}
        miles · {d.listing.locationPostcodeArea ?? 'Location not supplied'}
      </Text>
      <Text style={text}>
        {assessment && range
          ? `${priceAssessmentLabels[assessment.assessment]} · Estimated market range ${range}. Based on ${priceAssessmentBasis(assessment)}.`
          : 'There are too few comparable listings to estimate a market range.'}
      </Text>
      <View
        style={rnStyle({ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 })}
      >
        {d.sellerSummary.verifiedSeller && (
          <Text style={text}>
            {d.sellerSummary.dealerId
              ? 'Verified seller - Companies House name and active status confirmed'
              : '✓ Verified Seller · Email and phone confirmed'}
          </Text>
        )}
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
      </View>
      {d.sellerSummary.dealerId && (
        <Text style={text}>
          {d.sellerSummary.displayName}
          {d.sellerSummary.rating != null
            ? ' - ' +
              d.sellerSummary.rating.toFixed(1) +
              ' (' +
              d.sellerSummary.reviewCount +
              ' reviews)'
            : ''}
        </Text>
      )}
      {messageAction}
      <ScrollView
        horizontal
        accessibilityLabel="Vehicle detail sections"
        showsHorizontalScrollIndicator
      >
        <View style={rnStyle({ flexDirection: 'row', gap: 8 })}>
          {VEHICLE_DETAIL_TABS.map((t) => (
            <Button
              key={t}
              variant={tab === t ? 'primary' : 'secondary'}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === t }}
              onPress={() => {
                if (t !== tab) onSectionView?.(t);
                setTab(t);
              }}
            >
              {t}
            </Button>
          ))}
        </View>
      </ScrollView>
      <Text accessibilityRole="header" style={heading}>
        {tab}
      </Text>
      {sections[tab]!.map(([label, value], i) => (
        <View
          key={`${label}-${i}`}
          style={rnStyle({
            gap: 4,
            paddingVertical: 8,
            borderBottomWidth: 1,
            borderColor: tokens.border,
          })}
        >
          <Text style={rnStyle({ color: tokens.text, fontWeight: '600' })}>{label}</Text>
          <Text style={text}>{value}</Text>
        </View>
      ))}
      <Text accessibilityRole="header" style={heading}>
        Ask AI about this car
      </Text>
      <Text style={text}>
        {preview
          ? 'Buyers can ask questions once the advert is live.'
          : verified
            ? 'Answers use recorded facts. General engine advice is labelled separately.'
            : 'Sign in with a verified email to ask a question.'}
      </Text>
      <Input
        accessibilityLabel="Question about this car"
        value={question}
        onChangeText={setQuestion}
        maxLength={1000}
        editable={canAsk && !busy}
        placeholder="Does it have full service history?"
      />
      <Button
        loading={busy}
        disabled={!canAsk || !question.trim()}
        onPress={async () => {
          if (busy || !canAsk || !onAsk) return;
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
        Ask AI
      </Button>
      <Text accessibilityLiveRegion="polite" style={text}>
        {answer}
      </Text>
    </View>
  );
}
