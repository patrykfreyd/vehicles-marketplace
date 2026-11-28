import { LandingPage } from '../_components/landing-page';
import { publicMetadata } from '../_lib/public-pages';

export const metadata = publicMetadata('Pricing', 'Marketplace pricing for sellers.', '/pricing');

export default function PricingPage() {
  return (
    <LandingPage
      path="/pricing"
      title="Pricing"
      links={[{ href: '/sell', label: 'Selling a car' }]}
    >
      <p className="text-textMuted">Seller pricing will be published here.</p>
    </LandingPage>
  );
}
