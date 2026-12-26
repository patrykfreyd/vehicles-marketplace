import { HomeAccount } from './_components/home-account';
import { LandingPage } from './_components/landing-page';
import { RecommendedCars } from './_components/recommended-cars';
import { publicMetadata } from './_lib/public-pages';

export const dynamic = 'force-dynamic';

export function generateMetadata() {
  return publicMetadata(
    'Buy, sell and research cars',
    'Browse cars for sale, research specifications and find your next car.',
    '/',
  );
}

export default function HomePage() {
  return (
    <LandingPage
      title="Vehicles Marketplace"
      path="/"
      belowHero={<RecommendedCars />}
      links={[
        { href: '/search', label: 'Search cars' },
        { href: '/research', label: 'Research cars' },
      ]}
    >
      <HomeAccount />
    </LandingPage>
  );
}
