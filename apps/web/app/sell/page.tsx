import { LandingPage } from '../_components/landing-page';
import { publicMetadata } from '../_lib/public-pages';

export const metadata = publicMetadata(
  'Sell my car',
  'Explore how to sell a car on Vehicles Marketplace.',
  '/sell',
);

export default function SellPage() {
  return (
    <LandingPage
      path="/sell"
      title="Sell my car"
      links={[
        { href: '/how-it-works', label: 'How it works' },
        { href: '/pricing', label: 'View pricing' },
      ]}
    />
  );
}
