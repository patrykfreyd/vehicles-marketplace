import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { apiClient } from './api-client';

const storageKey = 'marketplace-expo-push-token';

export async function nativeNotifications() {
  if (
    (Platform.OS === 'ios' || Platform.OS === 'android') &&
    Constants.executionEnvironment !== ExecutionEnvironment.StoreClient
  )
    return import('expo-notifications');
}

export async function registerPushNotifications(requestPermission: boolean, signal?: AbortSignal) {
  const projectId =
    process.env.EXPO_PUBLIC_EAS_PROJECT_ID ??
    Constants.easConfig?.projectId ??
    Constants.expoConfig?.extra?.eas?.projectId;
  const platform = Platform.OS;
  if (!projectId || (platform !== 'ios' && platform !== 'android')) return 'unavailable';
  const notifications = await nativeNotifications();
  if (!notifications || signal?.aborted) return 'unavailable';
  if (platform === 'android') {
    await notifications.setNotificationChannelAsync('vehicle-alerts', {
      name: 'Vehicle alerts',
      importance: notifications.AndroidImportance.DEFAULT,
    });
  }
  const stored = await SecureStore.getItemAsync(storageKey);
  let permissions = await notifications.getPermissionsAsync();
  if (!permissions.granted && requestPermission && permissions.canAskAgain)
    permissions = await notifications.requestPermissionsAsync();
  if (!permissions.granted) {
    if (stored && !signal?.aborted) await unregisterPushNotifications();
    return 'denied';
  }
  const { data: token } = await notifications.getExpoPushTokenAsync({ projectId });
  if (signal?.aborted) return 'unavailable';
  const response = await apiClient.PUT('/api/v1/notifications/device-token', {
    body: { token, platform },
    signal,
  });
  if (!response.response.ok) throw new Error('Unable to register this device.');
  await SecureStore.setItemAsync(storageKey, token);
  if (stored && stored !== token)
    await apiClient.DELETE('/api/v1/notifications/device-token', {
      body: { token: stored },
      signal,
    });
  return 'enabled';
}

export async function unregisterPushNotifications() {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return;
  const token = await SecureStore.getItemAsync(storageKey);
  if (!token) return;
  const response = await apiClient.DELETE('/api/v1/notifications/device-token', {
    body: { token },
  });
  if (response.response.ok) await SecureStore.deleteItemAsync(storageKey);
}
