import { useLocalSearchParams } from 'expo-router';
import { AdvertWizardScreen } from '../../../components/advert-wizard/wizard';

export default function Page() {
  const { listingId } = useLocalSearchParams<{ listingId: string }>();
  return <AdvertWizardScreen id={listingId} />;
}
