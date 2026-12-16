import { SearchExperience } from '../_components/search-experience';
import { publicMetadata } from '../_lib/public-pages';

export const metadata = publicMetadata(
  'AI Car Finder',
  'Describe the car you need and explore matching listings.',
  '/ai-car-finder',
);

export default function AiCarFinderPage() {
  return (
    <div data-page-type="SEARCH">
      <PageView pageType="SEARCH" />
      <SearchExperience initialMode="finder" />
    </div>
  );
}
import { PageView } from '../_components/analytics';
