import { cache } from 'react';
import Link from 'next/link';
import {
  PublicListingPageSchema,
  RecommendationQuerySchema,
  type PublicListingPage,
} from '@vehicles-marketplace/validation';
import { money, specRows } from '@vehicles-marketplace/utils';
import { Badge, Card, SpecRows } from '@vehicles-marketplace/ui-web';
import { VehicleDetailPage } from '../../_components/vehicle-detail-page';
import { PageView } from '../../_components/analytics';
import { JsonLd } from '../../_components/json-ld';
import { publicMetadata, readPublicPage, siteUrl } from '../../_lib/public-pages';

const getListing = cache((id: string) =>
  readPublicPage(`listings/${encodeURIComponent(id)}`, PublicListingPageSchema),
);
type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props) {
  const { id } = await params;
  const listing = await getListing(id);
  if (!listing)
    return {
      title: 'Vehicle listing | Vehicles Marketplace',
      robots: { index: false, follow: false },
    };
  const description =
    listing.description?.replace(/\s+/g, ' ').trim().slice(0, 160) ||
    `${listing.title} advertised at ${money(listing.pricePence)} with ${listing.mileageMiles.toLocaleString('en-GB')} miles.`;
  return publicMetadata(listing.title, description, `/listings/${encodeURIComponent(id)}`);
}

function PublicPreview({ listing }: { listing: PublicListingPage }) {
  const rows = specRows({
    Mileage: `${listing.mileageMiles.toLocaleString('en-GB')} miles`,
    'First registered': listing.firstRegisteredAt?.slice(0, 10),
    Fuel: listing.fuel,
    'Body style': listing.bodyStyle,
    Location: listing.location,
  });
  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <Link href="/search" className="text-primary underline">
        Back to search
      </Link>
      <div className="grid gap-6 md:grid-cols-2">
        {!!listing.images.length && (
          <img
            src={listing.images[0]}
            alt={listing.title}
            className="aspect-[4/3] w-full rounded-xl object-cover"
          />
        )}
        <Card className="space-y-4 p-6">
          <p className="text-sm text-textMuted">
            {listing.status === 'RESERVED' ? 'Reserved' : 'For sale'}
          </p>
          <h1 className="text-3xl font-semibold">{listing.title}</h1>
          {(listing.verifiedVehicle || listing.verifiedSeller) && (
            <div className="flex flex-wrap gap-2">
              {listing.verifiedVehicle && (
                <Badge variant="success" title="Registration and MOT mileage checks">
                  Verified Vehicle
                </Badge>
              )}
              {listing.verifiedSeller && (
                <Badge
                  variant="success"
                  title={listing.dealer ? 'Companies House verified' : 'Email and phone confirmed'}
                >
                  Verified Seller
                </Badge>
              )}
            </div>
          )}
          <p className="text-3xl font-bold">{money(listing.pricePence, 'exact')}</p>
          <SpecRows rows={rows} />
          {listing.dealer && (
            <Link href={'/dealers/' + listing.dealer.id} className="block underline">
              {listing.dealer.businessName}
              {listing.dealer.rating !== null
                ? ' ? ' +
                  listing.dealer.rating.toFixed(1) +
                  ' (' +
                  listing.dealer.reviewCount +
                  ' reviews)'
                : ''}
            </Link>
          )}
          {listing.researchPath && (
            <Link href={listing.researchPath} className="block text-primary underline">
              Research this car
            </Link>
          )}
          <Link href="/login" className="block text-primary underline">
            Log in for full vehicle details
          </Link>
        </Card>
      </div>
      {listing.description && <p className="whitespace-pre-line">{listing.description}</p>}
    </main>
  );
}

export default async function Page({ params, searchParams }: Props) {
  const { id } = await params;
  const [listing, query] = await Promise.all([getListing(id), searchParams]);
  const recommendation = RecommendationQuerySchema.safeParse(query).data;
  const url = siteUrl(`/listings/${encodeURIComponent(id)}`);
  return (
    <div data-page-type="LISTING" data-catalogue-id={listing?.derivativeId}>
      {listing && (
        <PageView
          pageType="LISTING"
          catalogueId={listing.derivativeId}
          dimensions={{ listingId: id, derivativeId: listing.derivativeId }}
        />
      )}
      {listing && (
        <JsonLd
          value={{
            '@context': 'https://schema.org',
            '@type': ['Product', 'Vehicle'],
            name: listing.title,
            url,
            description: listing.description ?? undefined,
            image: listing.images.length
              ? listing.images.map((image) => new URL(image, url).href)
              : undefined,
            brand: listing.make ? { '@type': 'Brand', name: listing.make } : undefined,
            model: listing.model,
            fuelType: listing.fuel,
            bodyType: listing.bodyStyle,
            dateVehicleFirstRegistered: listing.firstRegisteredAt?.slice(0, 10),
            mileageFromOdometer: {
              '@type': 'QuantitativeValue',
              unitCode: 'SMI',
              value: listing.mileageMiles,
            },
            offers: {
              '@type': 'Offer',
              url,
              price: (listing.pricePence / 100).toFixed(2),
              priceCurrency: 'GBP',
              availability: `https://schema.org/${listing.status === 'LIVE' ? 'InStock' : 'OutOfStock'}`,
            },
          }}
        />
      )}
      <VehicleDetailPage
        id={id}
        recommendation={recommendation}
        derivativeId={listing?.derivativeId}
        publicPreview={listing ? <PublicPreview listing={listing} /> : undefined}
      />
    </div>
  );
}
