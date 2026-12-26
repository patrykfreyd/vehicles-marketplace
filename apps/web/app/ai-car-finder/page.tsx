import { SearchExperience } from '../_components/search-experience';
import { publicMetadata } from '../_lib/public-pages';

export const dynamic = 'force-dynamic';

export function generateMetadata() {
  return publicMetadata(
    'AI Car Finder',
    'Describe the car you need and explore matching listings.',
    '/ai-car-finder',
  );
}

export default function AiCarFinderPage() {
  return (
    <div data-page-type="SEARCH">
      <PageView pageType="SEARCH" />
      <SearchExperience initialMode="finder" />
    </div>
  );
}
import { PageView } from '../_components/analytics';
