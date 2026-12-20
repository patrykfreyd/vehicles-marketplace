import { Processor, WorkerHost } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import type { Job } from 'bullmq';
import { createId } from '@vehicles-marketplace/utils';
import { db } from '@vehicles-marketplace/db';
import type { Env } from '@vehicles-marketplace/config';
import {
  buildDvlaClient,
  DvlaNotFoundError,
  dvlaLookupFields,
  lookupVehicleFields,
} from '@vehicles-marketplace/vehicle-intelligence';
import {
  DEALER_BULK_QUEUE,
  RegistrationInputSchema,
  CreateVehicleRequestSchema,
  CreateListingRequestSchema,
} from '@vehicles-marketplace/validation';

type CsvRow = { rowNumber: number; fields: Record<string, string>; malformed: boolean };
type UploadJob = { uploadId: string; rows: CsvRow[] };

@Processor(DEALER_BULK_QUEUE)
export class DealerBulkProcessor extends WorkerHost {
  private readonly dvla;
  constructor(config: ConfigService<Env, true>) {
    super();
    this.dvla = buildDvlaClient({
      apiKey: config.get('DVLA_API_KEY', { infer: true }),
      baseUrl: config.get('DVLA_API_BASE_URL', { infer: true }),
    });
  }

  async process(job: Job<UploadJob>) {
    const { uploadId, rows } = job.data;
    const upload = await db.dealerBulkUpload.findUniqueOrThrow({ where: { id: uploadId } });
    if (upload.status === 'COMPLETED') return;
    await db.dealerBulkUpload.update({ where: { id: uploadId }, data: { status: 'PROCESSING' } });
    try {
      for (const row of rows) {
        if (
          await db.dealerBulkUploadRow.findUnique({
            where: { uploadId_rowNumber: { uploadId, rowNumber: row.rowNumber } },
          })
        )
          continue;
        await this.importRow(upload, row, job.attemptsMade + 1 >= (job.opts.attempts ?? 1));
      }
      await db.dealerBulkUpload.update({ where: { id: uploadId }, data: { status: 'COMPLETED' } });
    } catch (error) {
      if (job.attemptsMade + 1 >= (job.opts.attempts ?? 1))
        await db.dealerBulkUpload.update({ where: { id: uploadId }, data: { status: 'FAILED' } });
      throw error;
    }
  }

  private async importRow(
    upload: { id: string; dealerId: string; requestedById: string },
    row: CsvRow,
    lastAttempt: boolean,
  ) {
    const { fields, rowNumber } = row;
    const registration = RegistrationInputSchema.safeParse(fields.registration);
    const lookupId = createId('vlk'),
      vehicleId = createId('veh');
    const vehicle = CreateVehicleRequestSchema.safeParse({
      vehicleLookupId: lookupId,
      mileageMiles: fields.mileageMiles ? Number(fields.mileageMiles) : NaN,
    });
    const listing = CreateListingRequestSchema.safeParse({
      vehicleId,
      pricePence: fields.pricePence ? Number(fields.pricePence) : NaN,
      title: fields.title || undefined,
      description: fields.description || undefined,
    });
    const errors = [
      ...(row.malformed ? ['Column count does not match the header.'] : []),
      ...(!registration.success ? ['Enter a valid registration.'] : []),
      ...(!vehicle.success || (vehicle.success && vehicle.data.mileageMiles > 2147483647)
        ? ['Enter a valid whole-number mileage.']
        : []),
      ...(!listing.success ||
      (listing.success && (listing.data.pricePence <= 0 || listing.data.pricePence > 2147483647))
        ? ['Enter a positive whole-number price in pence.']
        : []),
    ];
    const report = {
      uploadId: upload.id,
      rowNumber,
      registration: registration.data ?? fields.registration ?? '',
      warnings: [] as string[],
      errors,
    };
    if (errors.length || !registration.success || !vehicle.success || !listing.success) {
      await db.dealerBulkUploadRow.createMany({ data: report, skipDuplicates: true });
      return;
    }
    let dvla;
    try {
      dvla = await this.dvla.lookup(registration.data);
    } catch (error) {
      if (!(error instanceof DvlaNotFoundError) && !lastAttempt) throw error;
      const message =
        error instanceof DvlaNotFoundError
          ? 'Registration not found by DVLA.'
          : 'DVLA lookup failed. Retry this row later.';
      await db.dealerBulkUploadRow.createMany({
        data: { ...report, errors: [message] },
        skipDuplicates: true,
      });
      return;
    }
    const derivative = fields.derivativeId
      ? await db.derivative.findFirst({
          where: { id: fields.derivativeId, status: 'APPROVED' },
          include: { generation: { include: { model: { include: { make: true } } } } },
        })
      : null;
    if (
      fields.derivativeId &&
      (!derivative ||
        derivative.generation.model.make.name.toUpperCase() !== dvla.make.toUpperCase())
    ) {
      await db.dealerBulkUploadRow.createMany({
        data: { ...report, errors: ['Choose an approved derivative matching the DVLA make.'] },
        skipDuplicates: true,
      });
      return;
    }
    if (!derivative) report.warnings.push('Confirm the vehicle derivative before publishing.');
    if (!listing.data.title || !listing.data.description)
      report.warnings.push('Complete advert title and description.');
    report.warnings.push('Add vehicle photographs and review the advert before publishing.');
    const lookup = dvlaLookupFields(this.dvla, registration.data, dvla);
    await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM dealers WHERE id = ${upload.dealerId} FOR UPDATE`;
      if (
        await tx.dealerBulkUploadRow.findUnique({
          where: { uploadId_rowNumber: { uploadId: upload.id, rowNumber } },
        })
      )
        return;
      const member = await tx.dealerStaff.findUnique({
        where: { dealerId_userId: { dealerId: upload.dealerId, userId: upload.requestedById } },
        include: { user: true },
      });
      if (!member || member.role === 'STAFF' || member.user.bannedAt) {
        await tx.dealerBulkUploadRow.create({
          data: { ...report, warnings: [], errors: ['Upload permission was revoked.'] },
        });
        return;
      }
      const duplicate = await tx.listing.findFirst({
        where: {
          dealerId: upload.dealerId,
          status: { in: ['DRAFT', 'LIVE', 'RESERVED', 'PAUSED'] },
          vehicle: { registration: registration.data },
        },
      });
      if (duplicate) {
        await tx.dealerBulkUploadRow.create({
          data: {
            ...report,
            warnings: [],
            errors: ['Registration already exists in dealer inventory.'],
          },
        });
        return;
      }
      await tx.vehicleLookup.create({
        data: {
          id: lookupId,
          requestedByUserId: upload.requestedById,
          ...lookup,
          selectedDerivativeId: derivative?.id,
          matchedManually: !!derivative,
        },
      });
      const listingId = createId('lst');
      await tx.listing.create({
        data: {
          id: listingId,
          seller: { connect: { id: upload.requestedById } },
          dealer: { connect: { id: upload.dealerId } },
          pricePence: listing.data.pricePence,
          title: listing.data.title,
          description: listing.data.description,
          wizardStep: derivative ? 'details' : 'vehicle',
          wizardMileageSet: true,
          wizardCreated: true,
          draftActivityAt: new Date(),
          vehicle: {
            create: {
              id: vehicleId,
              ownerId: upload.requestedById,
              ...lookupVehicleFields({ id: lookupId, ...lookup }),
              derivativeId: derivative?.id,
              mileageMiles: vehicle.data.mileageMiles,
            },
          },
          priceHistory: { create: { id: createId('lph'), pricePence: listing.data.pricePence } },
        },
      });
      await tx.dealerBulkUploadRow.create({ data: { ...report, listingId } });
    });
  }
}
