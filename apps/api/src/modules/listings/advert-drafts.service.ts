import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { db, Prisma, type Listing } from '@vehicles-marketplace/db';
import { lookupVehicleFields } from '@vehicles-marketplace/vehicle-intelligence';
import { createId } from '@vehicles-marketplace/utils';
import {
  ADVERT_STEPS,
  AdvertStepSchema,
  DraftAdvertSchema,
  reachableAdvertStep,
  type AdvertStep,
  type CurrentUser,
  type DraftOption,
  type DraftOptionsQuery,
  type DraftState,
} from '@vehicles-marketplace/validation';
import { lockDealer, requireDealerRole } from '../dealers/dealer-access';
import { ListingsService } from './listings.service';

async function draftStep(tx: Prisma.TransactionClient, listing: Listing): Promise<AdvertStep> {
  const [vehicle, photoCount] = await Promise.all([
    tx.vehicle.findUniqueOrThrow({
      where: { id: listing.vehicleId },
      select: { derivative: { select: { status: true } } },
    }),
    tx.media.count({ where: { listingId: listing.id, status: 'DONE' } }),
  ]);
  return reachableAdvertStep(AdvertStepSchema.parse(listing.wizardStep ?? 'details'), {
    derivative: vehicle.derivative?.status === 'APPROVED',
    mileage: listing.wizardStep === null || listing.wizardMileageSet,
    photo: photoCount > 0,
    title: listing.title,
    description: listing.description,
    pricePence: listing.pricePence,
  });
}

@Injectable()
export class AdvertDraftsService {
  constructor(private readonly listings: ListingsService) {}

  async start(
    user: CurrentUser,
    attemptId: string,
    lookupId?: string,
    createdFromIp?: string,
    dealerId?: string,
  ): Promise<DraftState> {
    if (dealerId) await requireDealerRole(dealerId, user.id);
    if (await db.listing.findUnique({ where: { id: attemptId }, select: { id: true } })) {
      return this.get(user, attemptId);
    }
    const lookup = lookupId
      ? await db.vehicleLookup.findFirst({ where: { id: lookupId, requestedByUserId: user.id } })
      : null;
    if (lookupId && !lookup) throw new NotFoundException('Vehicle lookup not found');
    const derivative = lookup?.selectedDerivativeId
      ? await db.derivative.findFirst({
          where: { id: lookup.selectedDerivativeId, status: 'APPROVED' },
        })
      : null;
    try {
      await db.$transaction(async (tx) => {
        if (dealerId) {
          await lockDealer(tx, dealerId);
          await requireDealerRole(dealerId, user.id, undefined, tx);
        }
        await tx.listing.create({
          data: {
            id: attemptId,
            seller: { connect: { id: user.id } },
            ...(dealerId ? { dealer: { connect: { id: dealerId } } } : {}),
            createdFromIp,
            pricePence: 0,
            wizardStep: derivative ? 'details' : 'vehicle',
            wizardCreated: true,
            draftActivityAt: new Date(),
            vehicle: {
              create: {
                id: createId('veh'),
                ownerId: user.id,
                ...(lookup
                  ? lookupVehicleFields(lookup)
                  : { registration: '', registrationVerified: false }),
                derivativeId: derivative?.id,
                mileageMiles: 0,
              },
            },
          },
        });
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002')
        throw error;
      const existing = await db.listing.findFirst({
        where: {
          sellerId: user.id,
          OR: [
            { id: attemptId },
            ...(lookupId ? [{ vehicle: { vehicleLookupId: lookupId } }] : []),
          ],
        },
      });
      if (!existing) throw new ConflictException('Start a new vehicle lookup for this draft.');
      return this.get(user, existing.id);
    }
    return this.get(user, attemptId);
  }

  async get(user: CurrentUser, id: string): Promise<DraftState> {
    const row = await this.listings.requireOwnedListingForMutation(id, user);
    this.requireDraft(row);
    const [listing, step, vehicle] = await Promise.all([
      this.listings.getById(user, id),
      draftStep(db, row),
      db.vehicle.findUniqueOrThrow({
        where: { id: row.vehicleId },
        select: {
          derivative: {
            select: {
              name: true,
              generation: { select: { model: { select: { make: { select: { name: true } } } } } },
            },
          },
        },
      }),
    ]);
    const derivative = vehicle.derivative;
    return {
      listing,
      step,
      mileageSet: row.wizardStep === null || row.wizardMileageSet,
      lastGeneratedAdvert: DraftAdvertSchema.safeParse(row.lastGeneratedAdvert).data ?? null,
      vehicleName: derivative
        ? `${derivative.generation.model.make.name} ${derivative.name}`
        : null,
    };
  }

  async saveVehicle(user: CurrentUser, id: string, registration: string, derivativeId: string) {
    await this.listings.requireOwnedListingForMutation(id, user);
    await db.$transaction(async (tx) => {
      const row = await this.lockDraft(tx, id);
      const derivative = await tx.derivative.findFirst({
        where: { id: derivativeId, status: 'APPROVED' },
      });
      if (!derivative) throw new ConflictException('Choose an approved vehicle derivative.');
      const vehicle = await tx.vehicle.findUniqueOrThrow({ where: { id: row.vehicleId } });
      if (vehicle.vehicleLookupId && vehicle.registration !== registration) {
        throw new ConflictException('Use the registration from the vehicle lookup.');
      }
      if (vehicle.vehicleLookupId) {
        await tx.vehicleLookup.update({
          where: { id: vehicle.vehicleLookupId },
          data: {
            selectedDerivativeId: derivativeId,
            matchedManually: true,
            predictionAccepted: false,
          },
        });
      }
      await tx.vehicle.update({
        where: { id: row.vehicleId },
        data: {
          registration,
          derivativeId,
          ...(vehicle.registration !== registration && {
            registrationVerified: false,
            motFetchedAt: null,
            mileageConsistencyFlag: false,
            manualVerificationOverride: null,
            motHistory: { deleteMany: {} },
          }),
        },
      });
      if (vehicle.derivativeId !== derivativeId || row.wizardStep === 'vehicle') {
        await tx.listing.update({
          where: { id },
          data: {
            wizardStep: 'details',
            wizardMileageSet: row.wizardStep === null || row.wizardMileageSet,
          },
        });
      }
    });
    return this.get(user, id);
  }

  async complete(user: CurrentUser, id: string, step: AdvertStep) {
    await this.listings.requireOwnedListingForMutation(id, user);
    await db.$transaction(async (tx) => {
      const row = await this.lockDraft(tx, id);
      const reachable = await draftStep(tx, row);
      const index = ADVERT_STEPS.indexOf(step);
      if (index > ADVERT_STEPS.indexOf(reachable))
        throw new ConflictException('Complete the previous steps first.');
      if (step === 'publish')
        throw new ConflictException('Use the publish action to make your advert live.');
      const next = ADVERT_STEPS[index + 1]!;
      const checkpoint = AdvertStepSchema.parse(row.wizardStep ?? 'details');
      const candidate = {
        ...row,
        wizardStep: next,
        wizardMileageSet: row.wizardStep === null || row.wizardMileageSet,
      };
      if (ADVERT_STEPS.indexOf(await draftStep(tx, candidate)) < index + 1) {
        const messages: Partial<Record<AdvertStep, string>> = {
          vehicle: 'Confirm the vehicle derivative before continuing.',
          details: 'Enter the vehicle mileage before continuing.',
          photos: 'Add at least one successfully processed photo before continuing.',
          advert: 'Enter both an advert title and description before continuing.',
          price: 'Set a price before continuing.',
        };
        throw new ConflictException(messages[step] ?? 'Complete the previous steps first.');
      }
      if (ADVERT_STEPS.indexOf(checkpoint) < index + 1 || row.wizardStep === null) {
        await tx.listing.update({
          where: { id },
          data: { wizardStep: next, wizardMileageSet: candidate.wizardMileageSet },
        });
      }
    });
    return this.get(user, id);
  }

  async discard(user: CurrentUser, id: string) {
    await this.listings.requireOwnedListingForMutation(id, user);
    await db.$transaction(async (tx) => {
      const row = await this.lockDraft(tx, id);
      const media = await tx.media.findMany({ where: { listingId: id } });
      const paths = media.flatMap((m) =>
        [m.originalPath, m.largePath, m.mediumPath, m.thumbnailPath].filter(
          (path): path is string => Boolean(path),
        ),
      );
      if (paths.length) await tx.discardedDraftMedia.create({ data: { listingId: id, paths } });
      await tx.listing.delete({ where: { id } });
      if (row.wizardCreated) await tx.vehicle.delete({ where: { id: row.vehicleId } });
    });
  }

  async options({ kind, parentId }: DraftOptionsQuery): Promise<DraftOption[]> {
    const approved = { status: 'APPROVED' } as const;
    const visibleGeneration = { derivatives: { some: approved } };
    const visibleModel = { generations: { some: visibleGeneration } };
    const select = { id: true, name: true } as const;
    const orderBy = [{ name: 'asc' }, { id: 'asc' }] as const;
    switch (kind) {
      case 'make':
        return db.make.findMany({
          where: { models: { some: visibleModel } },
          select,
          orderBy: [...orderBy],
        });
      case 'model':
        return parentId
          ? db.model.findMany({
              where: { makeId: parentId, ...visibleModel },
              select,
              orderBy: [...orderBy],
            })
          : [];
      case 'generation': {
        if (!parentId) return [];
        const rows = await db.generation.findMany({
          where: { modelId: parentId, ...visibleGeneration },
          orderBy: [{ productionStartYear: 'desc' }, { id: 'asc' }],
        });
        return rows.map(({ id, code, productionStartYear, productionEndYear }) => ({
          id,
          name: `${code} (${productionStartYear}–${productionEndYear ?? 'present'})`,
        }));
      }
      case 'derivative':
        return parentId
          ? db.derivative.findMany({
              where: { generationId: parentId, ...approved },
              select,
              orderBy: [...orderBy],
            })
          : [];
      case 'equipment':
        return db.equipment.findMany({ select, orderBy: [...orderBy] });
    }
  }

  private requireDraft(row: Listing) {
    if (row.status !== 'DRAFT') throw new ConflictException('This listing is no longer a draft.');
  }

  private async lockDraft(tx: Prisma.TransactionClient, id: string) {
    const result = await tx.listing.updateMany({
      where: { id, status: 'DRAFT' },
      data: { draftActivityAt: new Date() },
    });
    if (!result.count) throw new ConflictException('This listing is no longer a draft.');
    return tx.listing.findUniqueOrThrow({ where: { id } });
  }
}
