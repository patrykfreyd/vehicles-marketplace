import { SearchExperience } from '../_components/search-experience';
import { publicMetadata } from '../_lib/public-pages';

export const dynamic = 'force-dynamic';

export function generateMetadata() {
  return publicMetadata(
    'AI Search',
    'Search for cars for sale using your own words.',
    '/ai-search',
  );
}

export default function AiSearchPage() {
  return (
    <div data-page-type="SEARCH">
      <PageView pageType="SEARCH" />
      <SearchExperience initialMode="search" />
    </div>
  );
}
import { PageView } from '../_components/analytics';
