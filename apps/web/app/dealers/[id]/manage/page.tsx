import { DealerDashboard } from '../../../_components/dealer-dashboard';
export const metadata = { title: 'Dealer management', robots: { index: false } };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <DealerDashboard id={(await params).id} />;
}
