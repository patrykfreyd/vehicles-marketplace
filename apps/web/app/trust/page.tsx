import { LandingPage } from '../_components/landing-page';
import { publicMetadata } from '../_lib/public-pages';

export const metadata = publicMetadata(
  'Trust and verification',
  'Vehicle checks and seller verification on Vehicles Marketplace.',
  '/trust',
);

export default function TrustPage() {
  return (
    <LandingPage
      path="/trust"
      title="Trust and verification"
      links={[{ href: '/research/articles', label: 'Read buying guides' }]}
    >
      <p className="text-textMuted">
        Details about marketplace checks and seller verification will appear here.
      </p>
    </LandingPage>
  );
}
