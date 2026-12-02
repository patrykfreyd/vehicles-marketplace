import { SellerPerformancePage } from '../../_components/seller-performance';

export const metadata = { title: 'Advert performance', robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ listingId: string }> }) {
  return <SellerPerformancePage id={(await params).listingId} />;
}
