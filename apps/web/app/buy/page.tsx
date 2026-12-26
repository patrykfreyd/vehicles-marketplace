import { LandingPage } from '../_components/landing-page';
import { publicMetadata } from '../_lib/public-pages';

export const dynamic = 'force-dynamic';

export function generateMetadata() {
  return publicMetadata('Buy cars', 'Find cars for sale and research your next car.', '/buy');
}

export default function BuyPage() {
  return (
    <LandingPage
      path="/buy"
      title="Buy cars"
      type="SEARCH"
      links={[
        { href: '/search', label: 'Browse cars for sale' },
        { href: '/research', label: 'Research cars' },
      ]}
    />
  );
}
