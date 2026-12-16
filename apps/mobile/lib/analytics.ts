import AsyncStorage from '@react-native-async-storage/async-storage';
import { getRandomBytes } from 'expo-crypto';
import { createAnalyticsTracker } from '@vehicles-marketplace/api-client';
import { apiClient } from './api-client';

const IDENTITY_KEY = 'marketplace.analytics.identity';
export const analytics = createAnalyticsTracker({
  platform: 'mobile',
  random: () => getRandomBytes(1)[0]! / 256,
  deviceType: () => 'mobile',
  loadIdentity: async () => JSON.parse((await AsyncStorage.getItem(IDENTITY_KEY)) ?? 'null'),
  saveIdentity: (identity) => AsyncStorage.setItem(IDENTITY_KEY, JSON.stringify(identity)),
  send: async (events) => {
    const { response } = await apiClient.POST('/api/v1/analytics/events', { body: { events } });
    return response.status;
  },
});
export const track = analytics.track;
