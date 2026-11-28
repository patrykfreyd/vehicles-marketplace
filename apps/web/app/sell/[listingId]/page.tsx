import { AdvertWizardPage } from '../../_components/advert-wizard/wizard';

export const metadata = { title: 'Resume advert', robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ listingId: string }> }) {
  return <AdvertWizardPage id={(await params).listingId} />;
}
