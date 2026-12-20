import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { db, Prisma } from '@vehicles-marketplace/db';
import { researchDerivativePath } from '@vehicles-marketplace/catalogue-types';
import type { StorageService } from '@vehicles-marketplace/storage';
import type { PublicListingPage } from '@vehicles-marketplace/validation';
import { isVerifiedSeller, isVerifiedVehicle } from '@vehicles-marketplace/utils';
import { publicDealer } from '../dealers/dealers.service';
import { STORAGE_SERVICE } from '../../common/storage/storage.tokens';

const visibleStatus = { in: ['LIVE', 'RESERVED'] as ['LIVE', 'RESERVED'] };
const hierarchy = {
  select: { modelId: true, model: { select: { makeId: true } } },
} satisfies Prisma.GenerationDefaultArgs;

@Injectable()
export class PublicPagesService {
  constructor(@Inject(STORAGE_SERVICE) private readonly storage: StorageService) {}

  async listing(id: string): Promise<PublicListingPage> {
    const listing = await db.listing.findUnique({
      where: { id, status: visibleStatus },
      select: {
        id: true,
        title: true,
        description: true,
        status: true,
        pricePence: true,
        locationPostcodeArea: true,
        dealerId: true,
        seller: { select: { emailVerified: true, phoneVerified: true } },
        media: {
          where: { status: 'DONE' },
          orderBy: [{ isCoverPhoto: 'desc' }, { position: 'asc' }, { id: 'asc' }],
          select: { largePath: true, mediumPath: true, originalPath: true },
        },
        vehicle: {
          select: {
            mileageMiles: true,
            registrationVerified: true,
            mileageConsistencyFlag: true,
            manualVerificationOverride: true,
            firstRegisteredAt: true,
            derivative: {
              select: {
                id: true,
                name: true,
                fuel: true,
                bodyStyle: true,
                status: true,
                generationId: true,
                generation: {
                  select: {
                    modelId: true,
                    model: {
                      select: { name: true, makeId: true, make: { select: { name: true } } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!listing || (listing.status !== 'LIVE' && listing.status !== 'RESERVED')) {
      throw new NotFoundException('Listing not found');
    }
    const { vehicle } = listing;
    const dealer = listing.dealerId ? await publicDealer(listing.dealerId) : null;
    const derivative = vehicle.derivative?.status === 'APPROVED' ? vehicle.derivative : null;
    const make = derivative?.generation.model.make.name;
    const model = derivative?.generation.model.name;
    return {
      id,
      title: listing.title ?? (derivative ? `${make} ${derivative.name}` : 'Used car for sale'),
      description: listing.description,
      status: listing.status,
      verifiedVehicle: isVerifiedVehicle(vehicle),
      verifiedSeller: dealer ? !!dealer.verifiedAt : isVerifiedSeller(listing.seller),
      ...(dealer
        ? {
            dealer: {
              id: dealer.id,
              businessName: dealer.businessName,
              rating: dealer.rating,
              reviewCount: dealer.reviewCount,
            },
          }
        : {}),
      pricePence: listing.pricePence,
      location: listing.locationPostcodeArea,
      images: listing.media.map((item) =>
        this.storage.getUrl(item.largePath ?? item.mediumPath ?? item.originalPath),
      ),
      mileageMiles: vehicle.mileageMiles,
      firstRegisteredAt: vehicle.firstRegisteredAt?.toISOString() ?? null,
      make,
      model,
      fuel: derivative?.fuel,
      bodyStyle: derivative?.bodyStyle,
      derivativeId: derivative?.id,
      researchPath: derivative
        ? researchDerivativePath(
            derivative.generation.model.makeId,
            derivative.generation.modelId,
            derivative.generationId,
            derivative.id,
          )
        : undefined,
    };
  }

  async sitemap() {
    const [derivatives, articles, listings] = await Promise.all([
      db.derivative.findMany({
        where: { status: 'APPROVED' },
        select: { id: true, generationId: true, generation: hierarchy, updatedAt: true },
        orderBy: { id: 'asc' },
      }),
      db.article.findMany({
        where: { publishedAt: { lte: new Date() } },
        select: { slug: true, updatedAt: true },
        orderBy: { slug: 'asc' },
      }),
      db.listing.findMany({
        where: { status: visibleStatus },
        select: { id: true, updatedAt: true },
        orderBy: { id: 'asc' },
      }),
    ]);
    return [
      ...derivatives.map((d) => ({
        path: researchDerivativePath(
          d.generation.model.makeId,
          d.generation.modelId,
          d.generationId,
          d.id,
        ),
        updatedAt: d.updatedAt.toISOString(),
      })),
      ...articles.map((a) => ({
        path: `/research/articles/${a.slug}`,
        updatedAt: a.updatedAt.toISOString(),
      })),
      ...listings.map((l) => ({
        path: `/listings/${encodeURIComponent(l.id)}`,
        updatedAt: l.updatedAt.toISOString(),
      })),
    ];
  }
}
