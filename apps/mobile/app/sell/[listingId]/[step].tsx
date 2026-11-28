import { useLocalSearchParams } from 'expo-router';
import { AdvertWizardScreen } from '../../../components/advert-wizard/wizard';

export default function Page() {
  const { listingId, step } = useLocalSearchParams<{ listingId: string; step: string }>();
  return <AdvertWizardScreen id={listingId} segment={step} />;
}
