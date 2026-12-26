import { SearchExperience } from '../_components/search-experience';
import { publicMetadata } from '../_lib/public-pages';

export const dynamic = 'force-dynamic';

export function generateMetadata() {
  return publicMetadata(
    'Cars for sale',
    'Search for cars by make, model, price and more.',
    '/search',
  );
}

export default function SearchPage() {
  return (
    <div data-page-type="SEARCH">
      <PageView pageType="SEARCH" />
      <SearchExperience initialMode="regular" />
    </div>
  );
}
import { PageView } from '../_components/analytics';
