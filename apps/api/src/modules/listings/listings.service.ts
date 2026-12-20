/**
 * plans/11-vehicle-listing-data-model.md §6/§7/§8 — the Listing CRUD and
 * status-lifecycle business logic. Controllers depend only on this service
 * (Plan 05 §5's module template rule).
 */
import {
  ConflictException,
  Inject,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  db,
  lockFraudChecks,
  type Listing as ListingRow,
  type Prisma,
} from '@vehicles-marketplace/db';
import { createId, money } from '@vehicles-marketplace/utils';
import type {
  CreateListingRequest,
  CurrentUser as CurrentUserType,
  Listing,
  ListListingsQuery,
  PageResponse,
  UpdateListingRequest,
} from '@vehicles-marketplace/validation';
import { maskRegistration } from '@vehicles-marketplace/validation';
import {
  canAccessDealerListing,
  dealerListingAccess,
  lockDealer,
  requireDealerRole,
} from '../dealers/dealer-access';
import { VehiclesService } from '../vehicles/vehicles.service';
import {
  PostcodeNotFoundError,
  type GeocodedPostcode,
  type PostcodeGeocoder,
} from './geocoding/postcode-geocoder';
import { POSTCODE_GEOCODER } from './geocoding/postcode-geocoder.tokens';
import { DetailJobsService } from './detail-jobs.service';
import { canTransitionListing } from './listing-status';
import { requireDealerCapacity } from '../payments/promotion-effects';
import { NotificationsService } from '../notifications/notifications.service';
import { PricingService } from '../pricing/pricing.service';
import { checkListingPublication, checkLocationChange, checkLowPrice } from './listing-fraud';

/** §3's public-visibility rule: only these statuses are ever shown to anyone other than the owning seller or an admin. */
const PUBLICLY_VISIBLE_STATUSES = new Set(['LIVE', 'RESERVED']);

@Injectable()
export class ListingsService {
  constructor(
    private readonly vehiclesService: VehiclesService,
    @Inject(POSTCODE_GEOCODER) private readonly postcodeGeocoder: PostcodeGeocoder,
    @Optional() private readonly detailJobs?: DetailJobsService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly pricing?: PricingService,
  ) {}

  /** §10's second acceptance criterion — creating against a vehicle the caller doesn't own is a 403 (`VehiclesService.requireOwnedVehicle` already draws exactly this line). */
  async create(
    currentUser: CurrentUserType,
    input: CreateListingRequest,
    createdFromIp?: string,
  ): Promise<Listing> {
    if (input.dealerId) await requireDealerRole(input.dealerId, currentUser.id);
    const vehicle = await this.vehiclesService.requireOwnedVehicle(input.vehicleId, currentUser);

    const existingListing = await db.listing.findUnique({ where: { vehicleId: vehicle.id } });
    if (existingListing) {
      throw new ConflictException('This vehicle already has a listing.');
    }

    /**
     * plans/13-search-filtering.md §3/§4 — a `postcode` geocodes into the
     * public `latitude`/`longitude` distance search sorts on, and derives
     * the public `locationPostcodeArea` (overriding any directly-supplied
     * value, since a full postcode is strictly more authoritative). A bad
     * postcode is a 404, not a 500 — same "don't surface the provider's raw
     * error" convention as `VehicleLookupService.lookupByRegistration`.
     */
    const location = input.postcode ? await this.geocodePostcode(input.postcode) : undefined;

    const listingId = createId('lst');
    const listing = await db.$transaction(async (tx) => {
      if (input.dealerId) {
        await lockDealer(tx, input.dealerId);
        await requireDealerRole(input.dealerId, currentUser.id, undefined, tx);
      }
      const created = await tx.listing.create({
        data: {
          id: listingId,
          vehicleId: vehicle.id,
          sellerId: currentUser.id,
          dealerId: input.dealerId,
          createdFromIp,
          pricePence: input.pricePence,
          title: input.title,
          description: input.description,
          sellerPostcode: input.postcode,
          locationPostcodeArea: location?.postcodeArea ?? input.locationPostcodeArea ?? null,
          locationCountry: input.locationCountry,
          latitude: location?.latitude ?? null,
          longitude: location?.longitude ?? null,
        },
      });
      await tx.listingPriceHistory.create({
        data: { id: createId('lph'), listingId: created.id, pricePence: created.pricePence },
      });
      return created;
    });

    const vehicleDetail = await this.vehiclesService.toVehicleWithLinks(vehicle);
    return this.toListing(listing, vehicleDetail, [
      { id: listingId, pricePence: listing.pricePence, changedAt: listing.createdAt.toISOString() },
    ]);
  }

  /** §3/§10 — visible to anyone if `LIVE`/`RESERVED`; otherwise only the owning seller or an admin, and a stranger gets 404 (never a 403 — don't confirm a hidden listing's existence). Registration is masked for anyone but the owner/admin (§3). */
  async getById(currentUser: CurrentUserType, listingId: string): Promise<Listing> {
    const listing = await db.listing.findUnique({ where: { id: listingId } });
    const isOwnerOrAdmin =
      !!listing && (currentUser.isAdmin || (await canAccessDealerListing(listing, currentUser.id)));
    if (!listing || (!isOwnerOrAdmin && !PUBLICLY_VISIBLE_STATUSES.has(listing.status))) {
      throw new NotFoundException('Listing not found');
    }

    const vehicle = await db.vehicle.findUniqueOrThrow({ where: { id: listing.vehicleId } });
    const vehicleDetail = await this.vehiclesService.toVehicleWithLinks(vehicle);
    if (!isOwnerOrAdmin) {
      vehicleDetail.registration = maskRegistration(vehicleDetail.registration);
    }

    const priceHistory = await db.listingPriceHistory.findMany({
      where: { listingId },
      orderBy: { changedAt: 'asc' },
    });

    return this.toListing(
      listing,
      vehicleDetail,
      priceHistory.map((entry) => ({
        id: entry.id,
        pricePence: entry.pricePence,
        changedAt: entry.changedAt.toISOString(),
      })),
    );
  }

  /** §6/§7 — a `pricePence` change while `SOLD`/`ARCHIVED` is rejected; otherwise it inserts a `ListingPriceHistory` row in the same transaction as the update (never a separate, easy-to-forget step). */
  async update(
    currentUser: CurrentUserType,
    listingId: string,
    patch: UpdateListingRequest,
  ): Promise<Listing> {
    const listing = await this.requireOwnedListingForMutation(listingId, currentUser);
    const location = patch.postcode ? await this.geocodePostcode(patch.postcode) : undefined;

    const updated = await db.$transaction(async (tx) => {
      if (listing.dealerId && !currentUser.isAdmin) {
        await lockDealer(tx, listing.dealerId);
        await requireDealerRole(listing.dealerId, currentUser.id, undefined, tx);
      }
      const changed = await tx.listing.updateMany({
        where: { id: listingId, status: listing.status, updatedAt: listing.updatedAt },
        data: {
          pricePence: patch.pricePence,
          title: patch.title,
          description: patch.description,
          sellerPostcode: patch.postcode,
          latitude: location?.latitude,
          longitude: location?.longitude,
          locationPostcodeArea: location?.postcodeArea ?? patch.locationPostcodeArea,
          locationCountry: patch.locationCountry,
          draftActivityAt: listing.status === 'DRAFT' ? new Date() : undefined,
        },
      });
      if (!changed.count)
        throw new ConflictException('The listing changed. Refresh it before saving.');
      const result = await tx.listing.findUniqueOrThrow({ where: { id: listingId } });
      const priceChanged = result.pricePence !== listing.pricePence;
      if (location) await checkLocationChange(tx, listing, result);
      if (priceChanged) {
        if (listing.status === 'SOLD' || listing.status === 'ARCHIVED') {
          throw new ConflictException('Cannot change the price of a sold or archived listing.');
        }
        const eventKey = createId('lph');
        await tx.listingPriceHistory.create({
          data: { id: eventKey, listingId, pricePence: result.pricePence },
        });
        if (this.pricing && PUBLICLY_VISIBLE_STATUSES.has(result.status))
          await checkLowPrice(tx, result, this.pricing);
        if (PUBLICLY_VISIBLE_STATUSES.has(result.status) && result.pricePence < listing.pricePence)
          await this.notifyWatchers(
            tx,
            result,
            'PRICE_REDUCTION',
            'Watchlist price drop',
            `${result.title || 'A car on your watchlist'} dropped from ${money(listing.pricePence)} to ${money(result.pricePence)}.`,
            eventKey,
          );
      }
      return result;
    });

    if (
      (patch.description !== undefined && patch.description !== listing.description) ||
      (patch.title !== undefined && patch.title !== listing.title)
    ) {
      await this.detailJobs?.refresh(updated.id);
    }
    return this.getById(currentUser, updated.id);
  }

  private async geocodePostcode(postcode: string): Promise<GeocodedPostcode> {
    try {
      return await this.postcodeGeocoder.geocode(postcode);
    } catch (error) {
      if (error instanceof PostcodeNotFoundError) {
        throw new NotFoundException("We couldn't find that postcode.");
      }
      throw error;
    }
  }

  /** §7's transition table, enforced here. `-> LIVE` additionally requires a confirmed derivative, a set price, and at least one photo (§7/§10) — checked on every transition into `LIVE`, not just the first `DRAFT -> LIVE`, since a later edit could otherwise leave a live listing without them. */
  async updateStatus(
    currentUser: CurrentUserType,
    listingId: string,
    targetStatus: string,
    soldPricePence?: number,
  ): Promise<Listing> {
    const listing = await this.requireOwnedListingForMutation(listingId, currentUser);

    if (!canTransitionListing(listing.status, targetStatus)) {
      throw new ConflictException(
        `Cannot transition listing from ${listing.status} to ${targetStatus}.`,
      );
    }

    const now = new Date();
    await db.$transaction(
      async (tx) => {
        if (listing.dealerId && !currentUser.isAdmin) {
          await lockDealer(tx, listing.dealerId);
          await requireDealerRole(listing.dealerId, currentUser.id, undefined, tx);
          if (
            PUBLICLY_VISIBLE_STATUSES.has(targetStatus) &&
            !PUBLICLY_VISIBLE_STATUSES.has(listing.status)
          )
            await requireDealerCapacity(tx, listing.dealerId);
        }
        if (PUBLICLY_VISIBLE_STATUSES.has(targetStatus)) await lockFraudChecks(tx);
        const updated = await tx.listing.updateMany({
          where: { id: listingId, status: listing.status },
          data: {
            status: targetStatus as ListingRow['status'],
            publishedAt: targetStatus === 'LIVE' && !listing.publishedAt ? now : undefined,
            reservedAt: targetStatus === 'RESERVED' ? now : undefined,
            soldAt: targetStatus === 'SOLD' ? now : undefined,
            soldPricePence: targetStatus === 'SOLD' ? (soldPricePence ?? null) : undefined,
            archivedAt: targetStatus === 'ARCHIVED' ? now : undefined,
          },
        });
        if (!updated.count)
          throw new ConflictException(
            'The listing status changed. Refresh the listing and try again.',
          );
        if (targetStatus === 'LIVE') {
          const current = await tx.listing.findUniqueOrThrow({ where: { id: listingId } });
          await this.requirePublishable(
            tx,
            current,
            listing.status === 'DRAFT' && current.wizardStep !== null,
          );
          if (!listing.publishedAt) await this.notifyAlternatives(tx, current);
        }
        if (
          PUBLICLY_VISIBLE_STATUSES.has(targetStatus) &&
          !PUBLICLY_VISIBLE_STATUSES.has(listing.status)
        ) {
          const current = await tx.listing.findUniqueOrThrow({ where: { id: listingId } });
          await checkListingPublication(tx, current, this.pricing);
        }
        if (targetStatus === 'SOLD')
          await this.notifyWatchers(
            tx,
            listing,
            'AVAILABILITY_SOLD',
            'A watched car has sold',
            `${listing.title || 'A car on your watchlist'} has been marked as sold.`,
            `sold:${listingId}`,
          );
      },
      { timeout: 15_000 },
    );

    if (targetStatus === 'LIVE') await this.detailJobs?.refresh(listingId);
    return this.getById(currentUser, listingId);
  }

  private async notifyWatchers(
    tx: Prisma.TransactionClient,
    listing: ListingRow,
    type: 'PRICE_REDUCTION' | 'AVAILABILITY_SOLD',
    title: string,
    body: string,
    eventKey: string,
  ) {
    if (!this.notifications) return;
    const watchers = await tx.watchlist.findMany({
      where: { listingId: listing.id },
      select: { userId: true },
    });
    await this.notifications.notifyRecipients(
      tx,
      watchers.map(({ userId }) => userId),
      type,
      title,
      body,
      { listingId: listing.id },
      eventKey,
    );
  }

  private async notifyAlternatives(tx: Prisma.TransactionClient, listing: ListingRow) {
    if (!this.notifications || !this.pricing) return;
    const vehicle = await tx.vehicle.findUniqueOrThrow({
      where: { id: listing.vehicleId },
      select: {
        id: true,
        derivativeId: true,
        mileageMiles: true,
        firstRegisteredAt: true,
        derivative: { select: { status: true } },
      },
    });
    if (vehicle.derivative?.status !== 'APPROVED') return;
    const { comparables } = await this.pricing.comparablesFor(vehicle, tx);
    const moreExpensive = comparables
      .filter((row) => row.status !== 'SOLD' && row.pricePence > listing.pricePence)
      .map((row) => row.listingId);
    if (!moreExpensive.length) return;
    const watchers = await tx.watchlist.findMany({
      where: { listingId: { in: moreExpensive }, userId: { not: listing.sellerId } },
      distinct: ['userId'],
      select: { userId: true },
    });
    await this.notifications.notifyRecipients(
      tx,
      watchers.map(({ userId }) => userId),
      'NEW_ALTERNATIVE',
      'A cheaper alternative was listed',
      `${listing.title || 'A comparable car'} was listed for ${money(listing.pricePence)}.`,
      { listingId: listing.id },
      `alternative:${listing.id}`,
    );
  }

  async list(
    currentUser: CurrentUserType,
    query: ListListingsQuery,
  ): Promise<PageResponse<Listing>> {
    const targetSellerId = query.sellerId === 'me' ? currentUser.id : query.sellerId;
    if (targetSellerId !== currentUser.id && !currentUser.isAdmin) {
      throw new ForbiddenException("You do not have access to this seller's listings");
    }

    if (query.dealerId && !currentUser.isAdmin)
      await requireDealerRole(query.dealerId, currentUser.id);
    const where = {
      ...(query.dealerId
        ? { dealerId: query.dealerId }
        : currentUser.isAdmin && targetSellerId !== currentUser.id
          ? { sellerId: targetSellerId }
          : dealerListingAccess(currentUser.id)),
      ...(query.status ? { status: query.status } : {}),
    };
    const [total, rows] = await Promise.all([
      db.listing.count({ where }),
      db.listing.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
    ]);

    const items = await Promise.all(rows.map((row) => this.getById(currentUser, row.id)));

    return {
      items,
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }

  /** §7's `DRAFT -> LIVE` precondition list. */
  private async requirePublishable(
    tx: Prisma.TransactionClient,
    listing: ListingRow,
    fromWizard: boolean,
  ): Promise<void> {
    const vehicle = await tx.vehicle.findUniqueOrThrow({
      where: { id: listing.vehicleId },
      include: { derivative: { select: { status: true } } },
    });
    if (!vehicle.derivativeId || (fromWizard && vehicle.derivative?.status !== 'APPROVED')) {
      throw new ConflictException(
        "Confirm the vehicle's derivative before publishing this listing.",
      );
    }
    const photoCount = await tx.media.count({
      where: { listingId: listing.id, status: fromWizard ? 'DONE' : undefined },
    });
    if (photoCount === 0) {
      throw new ConflictException(
        fromWizard
          ? 'Add at least one successfully processed photo before publishing this listing.'
          : 'Add at least one photo before publishing this listing.',
      );
    }
    if (listing.pricePence <= 0) {
      throw new ConflictException('Set a price before publishing this listing.');
    }
    if (fromWizard) {
      if (!listing.wizardMileageSet)
        throw new ConflictException('Enter the vehicle mileage before publishing.');
      if (!listing.title?.trim() || !listing.description?.trim())
        throw new ConflictException('Enter an advert title and description before publishing.');
      if (listing.wizardStep !== 'publish')
        throw new ConflictException('Complete the review before publishing.');
    }
  }

  /**
   * Every mutating endpoint's ownership check (§3: `listing.sellerId ===
   * currentUser.id || currentUser.isAdmin`, written explicitly per Plan 07
   * §5's rule). The caller already supplied `listingId`, so a missing/
   * foreign listing is 404/403 respectively. Public (mirroring
   * `VehiclesService.requireOwnedVehicle`) so Plan 12's `MediaService`
   * reuses this exact rule instead of duplicating it.
   */
  async requireOwnedListingForMutation(
    listingId: string,
    currentUser: CurrentUserType,
  ): Promise<ListingRow> {
    const listing = await db.listing.findUnique({ where: { id: listingId } });
    if (!listing) throw new NotFoundException('Listing not found');
    if (!currentUser.isAdmin && !(await canAccessDealerListing(listing, currentUser.id))) {
      throw new ForbiddenException('You do not have access to this listing');
    }
    if (listing.status === 'SUSPENDED')
      throw new ConflictException('This listing is suspended. Contact support.');
    return listing;
  }

  private toListing(
    listing: ListingRow,
    vehicle: Listing['vehicle'],
    priceHistory: Listing['priceHistory'],
  ): Listing {
    return {
      id: listing.id,
      vehicleId: listing.vehicleId,
      vehicle,
      sellerId: listing.sellerId,
      ...(listing.dealerId ? { dealerId: listing.dealerId } : {}),
      status: listing.status,
      pricePence: listing.pricePence,
      title: listing.title,
      description: listing.description,
      locationPostcodeArea: listing.locationPostcodeArea,
      locationCountry: listing.locationCountry,
      publishedAt: listing.publishedAt ? listing.publishedAt.toISOString() : null,
      reservedAt: listing.reservedAt ? listing.reservedAt.toISOString() : null,
      soldAt: listing.soldAt ? listing.soldAt.toISOString() : null,
      archivedAt: listing.archivedAt ? listing.archivedAt.toISOString() : null,
      createdAt: listing.createdAt.toISOString(),
      updatedAt: listing.updatedAt.toISOString(),
      priceHistory,
    };
  }
}
