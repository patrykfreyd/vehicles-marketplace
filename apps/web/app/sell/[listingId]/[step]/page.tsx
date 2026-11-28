import { AdvertWizardPage } from '../../../_components/advert-wizard/wizard';

export const metadata = { title: 'Create an advert', robots: { index: false } };

export default async function Page({
  params,
}: {
  params: Promise<{ listingId: string; step: string }>;
}) {
  const { listingId, step } = await params;
  return <AdvertWizardPage id={listingId} segment={step} />;
}
