import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { AppState, Platform } from 'react-native';
import { API_URL } from './api-client';
import { authClient } from './auth-client';

export const chatConnection = {
  apiUrl: API_URL,
  headers:
    Platform.OS === 'web' ? undefined : async () => ({ cookie: await authClient.getCookie() }),
};

export function useChatActive() {
  const [active, setActive] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setActive(AppState.currentState === 'active' || AppState.currentState === null);
      const subscription = AppState.addEventListener('change', (state) =>
        setActive(state === 'active'),
      );
      return () => {
        subscription.remove();
        setActive(false);
      };
    }, []),
  );
  return active;
}
