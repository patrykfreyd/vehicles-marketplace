import { LandingPage } from '../_components/landing-page';
import { publicMetadata } from '../_lib/public-pages';

export const dynamic = 'force-dynamic';

export function generateMetadata() {
  return publicMetadata(
    'Trust and verification',
    'Vehicle checks and seller verification on Vehicles Marketplace.',
    '/trust',
  );
}

export default function TrustPage() {
  return (
    <LandingPage
      path="/trust"
      title="Trust and verification"
      links={[
        { href: '/search', label: 'Search vehicles' },
        { href: '/verify-phone', label: 'Verify your mobile number' },
        { href: '/research/articles', label: 'Read buying guides' },
      ]}
    >
      <div className="space-y-4 text-textMuted">
        <p>
          A Verified Vehicle badge covers DVLA registration and consistency with available MOT
          mileage readings. Use the Verified vehicles only filter in search to find these listings.
        </p>
        <p>
          A Verified Seller has confirmed their email address and mobile number. Phone verification
          is optional for sellers.
        </p>
        <p>
          For outstanding finance, theft and insurance write-offs, use a vehicle provenance report.
        </p>
      </div>
    </LandingPage>
  );
}
