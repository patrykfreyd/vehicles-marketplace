import type { Href } from 'expo-router';
import {
  notificationDestination,
  type NotificationPayload,
} from '@vehicles-marketplace/validation';

export function notificationHref(payload: NotificationPayload | null): Href | undefined {
  const destination = notificationDestination(payload);
  if (destination?.kind === 'viewing')
    return { pathname: '/viewings', params: { viewingRequestId: destination.id } };
  if (destination?.kind === 'listing')
    return { pathname: '/listings/[id]', params: { id: destination.id } };
  if (destination?.kind === 'advert')
    return { pathname: '/my-adverts/[listingId]', params: { listingId: destination.id } };
  if (destination?.kind === 'conversation')
    return { pathname: '/messages/[id]', params: { id: destination.id } };
}
