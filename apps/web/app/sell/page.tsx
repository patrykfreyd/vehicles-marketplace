import { LandingPage } from '../_components/landing-page';
import { publicMetadata } from '../_lib/public-pages';

export const dynamic = 'force-dynamic';

export function generateMetadata() {
  return publicMetadata(
    'Sell my car',
    'Explore how to sell a car on Vehicles Marketplace.',
    '/sell',
  );
}

export default function SellPage() {
  return (
    <LandingPage
      path="/sell"
      title="Sell my car"
      links={[
        { href: '/sell/new/vehicle', label: 'Sell a car' },
        { href: '/my-adverts', label: 'My Adverts' },
        { href: '/how-it-works', label: 'How it works' },
        { href: '/pricing', label: 'View pricing' },
      ]}
    />
  );
}
