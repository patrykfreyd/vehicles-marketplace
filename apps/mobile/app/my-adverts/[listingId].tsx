import { useLocalSearchParams } from 'expo-router';
import { SellerPerformanceScreen } from '../../components/seller-performance';

export default function Page() {
  const { listingId } = useLocalSearchParams<{ listingId: string }>();
  return <SellerPerformanceScreen id={listingId} />;
}
