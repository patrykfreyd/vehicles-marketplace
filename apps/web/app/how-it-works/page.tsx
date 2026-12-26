import { LandingPage } from '../_components/landing-page';
import { publicMetadata } from '../_lib/public-pages';

export const dynamic = 'force-dynamic';

export function generateMetadata() {
  return publicMetadata(
    'How it works',
    'Explore buying, selling and car research on Vehicles Marketplace.',
    '/how-it-works',
  );
}

export default function HowItWorksPage() {
  return (
    <LandingPage
      path="/how-it-works"
      title="How it works"
      links={[
        { href: '/buy', label: 'Buying a car' },
        { href: '/sell', label: 'Selling a car' },
      ]}
    />
  );
}
