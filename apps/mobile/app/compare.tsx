import { useEffect, useRef, useState } from 'react';
import { Link, Stack } from 'expo-router';
import { ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import * as Location from 'expo-location';
import { Button, rnStyle, useTheme } from '@vehicles-marketplace/ui-mobile';
import {
  compareSuperlatives,
  comparisonBadges,
  comparisonSections,
  money,
  signalCompare,
} from '@vehicles-marketplace/utils';
import {
  CompareResponseSchema,
  CompareVerdictResponseSchema,
  MOBILE_COMPARE_LIMIT,
  type CompareOrigin,
  type CompareVehicle,
  type CompareVerdict,
} from '@vehicles-marketplace/validation';
import { useCompareSelection } from '../components/compare-selection';
import { apiClient } from '../lib/api-client';
import { track } from '../lib/analytics';
import { useSession } from '../lib/auth-client';

export default function ComparePage() {
  const { ids, setIds } = useCompareSelection();
  const { tokens } = useTheme();
  const [origin, setOrigin] = useState<CompareOrigin>();
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  const text = rnStyle({ color: tokens.text });

  async function locate() {
    setLocationError('');
    setLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') {
        setLocationError('Allow location access in device settings to see distances.');
        return;
      }
      const { coords } = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      setOrigin({
        originLatitude: Math.round(coords.latitude * 100) / 100,
        originLongitude: Math.round(coords.longitude * 100) / 100,
      });
    } catch {
      setLocationError('Could not get your location. Please try again.');
    } finally {
      setLocating(false);
    }
  }

  return (
    <ScrollView
      style={rnStyle({ backgroundColor: tokens.background })}
      contentContainerStyle={rnStyle({ paddingBottom: 24, gap: 16 })}
    >
      <Stack.Screen options={{ title: 'Compare cars' }} />
      <View style={rnStyle({ padding: 16, gap: 10 })}>
        <Link
          href="/search"
          style={rnStyle({ color: tokens.primary, textDecorationLine: 'underline' })}
        >
          Browse cars
        </Link>
        <Text style={text}>
          {ids.length} of {MOBILE_COMPARE_LIMIT} cars selected
        </Text>
        {ids.length < 2 ? (
          <>
            <Text style={text}>
              Choose at least two cars. Use “Add to compare” on a search result or listing.
            </Text>
            {ids.length === 1 && (
              <Button variant="secondary" onPress={() => setIds([])}>
                Remove selected car
              </Button>
            )}
          </>
        ) : (
          <Button variant="secondary" loading={locating} onPress={() => void locate()}>
            {origin ? 'Update location' : 'Show distance from me'}
          </Button>
        )}
        {locationError && (
          <Text accessibilityRole="alert" style={text}>
            {locationError}
          </Text>
        )}
      </View>
      {ids.length >= 2 && (
        <CompareResults key={ids.join(',')} ids={ids} origin={origin} onChange={setIds} />
      )}
    </ScrollView>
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
  const { tokens } = useTheme();
  const [vehicles, setVehicles] = useState<CompareVehicle[]>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const viewed = useRef(false);
  const text = rnStyle({ color: tokens.text });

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

  const awards = compareSuperlatives(vehicles ?? []);
  return (
    <>
      <View style={rnStyle({ paddingHorizontal: 16, gap: 8 })}>
        {error && (
          <>
            <Text accessibilityRole="alert" style={text}>
              {error}
            </Text>
            <Button
              variant="secondary"
              onPress={() => {
                setError('');
                setAttempt((a) => a + 1);
              }}
            >
              Retry
            </Button>
          </>
        )}
        {!vehicles && !error && (
          <Text accessibilityLiveRegion="polite" style={text}>
            Loading comparison…
          </Text>
        )}
        {vehicles && vehicles.length < ids.length && (
          <>
            <Text style={text}>Some selected cars are no longer available.</Text>
            <Button variant="secondary" onPress={() => onChange(vehicles.map((v) => v.listingId))}>
              Remove unavailable cars
            </Button>
          </>
        )}
        {vehicles?.map((vehicle) => (
          <View
            key={vehicle.listingId}
            style={rnStyle({
              flexDirection: 'row',
              alignItems: 'center',
              padding: 10,
              gap: 10,
              backgroundColor: tokens.surface,
              borderColor: tokens.border,
              borderWidth: 1,
              borderRadius: 12,
            })}
          >
            {vehicle.thumbnailUrl && (
              <Image
                source={vehicle.thumbnailUrl}
                style={{ width: 56, height: 48, borderRadius: 6 }}
                contentFit="cover"
              />
            )}
            <View style={rnStyle({ flex: 1, gap: 3 })}>
              <Link
                href={{ pathname: '/listings/[id]', params: { id: vehicle.listingId } }}
                style={rnStyle({ color: tokens.primary, fontWeight: '600' })}
              >
                {vehicle.title}
              </Link>
              <Text style={text}>{money(vehicle.pricePence, 'exact')}</Text>
              {comparisonBadges(awards, vehicle.listingId).map((badge) => (
                <Text key={badge} style={rnStyle({ color: tokens.primary, fontSize: 12 })}>
                  {badge}
                </Text>
              ))}
            </View>
            <Button
              variant="ghost"
              size="sm"
              accessibilityLabel={`Remove ${vehicle.title} from comparison`}
              onPress={() => onChange(ids.filter((id) => id !== vehicle.listingId))}
            >
              Remove
            </Button>
          </View>
        ))}
      </View>
      {vehicles && vehicles.length >= 2 && <SectionCards vehicles={vehicles} />}
      {vehicles && vehicles.length === ids.length && (
        <OverallVerdict ids={ids} vehicles={vehicles} />
      )}
    </>
  );
}

function SectionCards({ vehicles }: { vehicles: CompareVehicle[] }) {
  const { width } = useWindowDimensions();
  const { tokens } = useTheme();
  return (
    <View style={rnStyle({ gap: 8 })}>
      <Text style={rnStyle({ color: tokens.textMuted, paddingHorizontal: 16 })}>
        Swipe to see more comparison sections.
      </Text>
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator
        accessibilityLabel="Comparison sections"
      >
        {comparisonSections(vehicles).map(([section, rows]) => (
          <View key={section} style={rnStyle({ width, paddingHorizontal: 16, paddingBottom: 8 })}>
            <View
              style={rnStyle({
                padding: 12,
                gap: 10,
                borderWidth: 1,
                borderRadius: 12,
                borderColor: tokens.border,
                backgroundColor: tokens.surface,
              })}
            >
              <Text
                accessibilityRole="header"
                style={rnStyle({ color: tokens.text, fontSize: 21, fontWeight: '600' })}
              >
                {section}
              </Text>
              <View style={rnStyle({ flexDirection: 'row', gap: 6 })}>
                {vehicles.map((v) => (
                  <Text
                    key={v.listingId}
                    numberOfLines={3}
                    style={rnStyle({
                      flex: 1,
                      color: tokens.primary,
                      fontSize: 13,
                      fontWeight: '600',
                    })}
                  >
                    {v.title}
                  </Text>
                ))}
              </View>
              {rows.map(([label, display], index) => (
                <View
                  key={`${label}-${index}`}
                  style={rnStyle({
                    borderTopWidth: 1,
                    borderColor: tokens.border,
                    paddingTop: 8,
                    gap: 4,
                  })}
                >
                  <Text
                    style={rnStyle({ color: tokens.textMuted, fontSize: 12, fontWeight: '600' })}
                  >
                    {label}
                  </Text>
                  <View style={rnStyle({ flexDirection: 'row', gap: 6 })}>
                    {vehicles.map((v) => {
                      const value = display(v);
                      return (
                        <Text
                          key={v.listingId}
                          accessibilityLabel={`${v.title}, ${label}, ${value}`}
                          style={rnStyle({ flex: 1, color: tokens.text, fontSize: 13 })}
                        >
                          {value}
                        </Text>
                      );
                    })}
                  </View>
                </View>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function OverallVerdict({ ids, vehicles }: { ids: string[]; vehicles: CompareVehicle[] }) {
  const { tokens } = useTheme();
  const { data: session } = useSession();
  const [verdict, setVerdict] = useState<CompareVerdict['bestOverall']>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const winner = vehicles.find((v) => v.listingId === verdict?.listingId);
  const text = rnStyle({ color: tokens.text });
  const link = rnStyle({ color: tokens.primary, textDecorationLine: 'underline' });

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
              ? 'A selected car is no longer available. Reopen the comparison.'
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
    <View
      style={rnStyle({
        marginHorizontal: 16,
        padding: 12,
        gap: 10,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: tokens.border,
        backgroundColor: tokens.surface,
      })}
    >
      <Text
        accessibilityRole="header"
        style={rnStyle({ color: tokens.text, fontSize: 21, fontWeight: '600' })}
      >
        AI best overall
      </Text>
      {winner && verdict ? (
        <>
          <Link
            style={link}
            href={{ pathname: '/listings/[id]', params: { id: winner.listingId } }}
          >
            {winner.title}
          </Link>
          <Text accessibilityLiveRegion="polite" style={text}>
            {verdict.reasoning}
          </Text>
        </>
      ) : !session ? (
        <Text style={text}>
          <Link href="/login" style={link}>
            Log in
          </Link>{' '}
          to get an AI verdict.
        </Text>
      ) : !session.user.emailVerified ? (
        <Text style={text}>Verify your email to get an AI verdict.</Text>
      ) : (
        <Button loading={busy} onPress={() => void loadVerdict()}>
          Get AI verdict
        </Button>
      )}
      {error && (
        <Text accessibilityRole="alert" style={text}>
          {error}
        </Text>
      )}
      <Text style={text}>
        For a recommendation based on your priorities, use{' '}
        <Link href="/car-finder" style={link}>
          AI Car Finder
        </Link>
        .
      </Text>
    </View>
  );
}
