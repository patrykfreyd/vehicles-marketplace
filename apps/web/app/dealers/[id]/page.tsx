import { DealerProfilePage } from '../../_components/dealer-profile';
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <DealerProfilePage id={(await params).id} />;
}
