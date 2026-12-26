import { LandingPage } from '../_components/landing-page';
import { publicMetadata } from '../_lib/public-pages';
import { PricingCatalogue } from './pricing-catalogue';

export const dynamic = 'force-dynamic';

export function generateMetadata() {
  return publicMetadata('Pricing', 'Marketplace pricing for sellers.', '/pricing');
}

export default function PricingPage() {
  return (
    <LandingPage
      path="/pricing"
      title="Pricing"
      links={[{ href: '/sell/new/vehicle', label: 'Sell a car' }]}
    >
      <PricingCatalogue />
    </LandingPage>
  );
}
