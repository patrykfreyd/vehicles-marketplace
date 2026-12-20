import { AdvertWizardPage } from '../../../_components/advert-wizard/wizard';

export const metadata = { title: 'Create an advert', robots: { index: false } };

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ listingId: string; step: string }>;
  searchParams: Promise<{ dealerId?: string | string[] }>;
}) {
  const [{ listingId, step }, query] = await Promise.all([params, searchParams]);
  return (
    <AdvertWizardPage
      id={listingId}
      segment={step}
      dealerId={typeof query.dealerId === 'string' ? query.dealerId : undefined}
    />
  );
}
