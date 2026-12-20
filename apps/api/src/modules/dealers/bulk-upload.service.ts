import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { db } from '@vehicles-marketplace/db';
import { createId } from '@vehicles-marketplace/utils';
import { DEALER_BULK_QUEUE, DealerBulkReportSchema } from '@vehicles-marketplace/validation';
import { requireDealerRole } from './dealer-access';

// RFC 4180 CSV fields, including quoted commas, newlines, and doubled quotes.
export function parseDealerCsv(csv: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    field = '',
    quoted = false,
    closed = false;
  for (let i = 0; i < csv.length; i++) {
    const char = csv[i]!;
    if (quoted) {
      if (char === '"' && csv[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
        closed = true;
      } else field += char;
      continue;
    }
    if (char === ',' || char === '\n' || char === '\r') {
      row.push(field);
      field = '';
      closed = false;
      if (char !== ',') {
        if (char === '\r' && csv[i + 1] === '\n') i++;
        if (row.some((value) => value.trim())) rows.push(row);
        row = [];
      }
    } else if (char === '"' && !field && !closed) quoted = true;
    else if (closed || char === '"') throw new BadRequestException('Invalid CSV quoting.');
    else field += char;
  }
  if (quoted) throw new BadRequestException('Unclosed quoted CSV field.');
  row.push(field);
  if (row.some((value) => value.trim())) rows.push(row);
  const headers = rows.shift()?.map((value) => value.replace(/^\uFEFF/, '').trim());
  if (
    !headers ||
    new Set(headers).size !== headers.length ||
    !['registration', 'mileageMiles', 'pricePence'].every((header) => headers.includes(header))
  )
    throw new BadRequestException(
      'CSV headers must include registration, mileageMiles and pricePence.',
    );
  if (!rows.length || rows.length > 1000)
    throw new BadRequestException('Upload between 1 and 1,000 vehicle rows.');
  return rows.map((values, index) => ({
    rowNumber: index + 2,
    fields: Object.fromEntries(headers.map((header, col) => [header, values[col]?.trim() ?? ''])),
    malformed: values.length !== headers.length,
  }));
}

@Injectable()
export class BulkUploadService {
  constructor(@InjectQueue(DEALER_BULK_QUEUE) private readonly queue: Queue) {}
  async start(id: string, userId: string, file?: Express.Multer.File) {
    await requireDealerRole(id, userId, ['OWNER', 'MANAGER']);
    if (!file?.buffer.length) throw new BadRequestException('Choose a CSV file.');
    const rows = parseDealerCsv(file.buffer.toString('utf8').replace(/^\uFEFF/, ''));
    const uploadId = createId('dup');
    await db.dealerBulkUpload.create({
      data: { id: uploadId, dealerId: id, requestedById: userId, totalRows: rows.length },
    });
    try {
      await this.queue.add(
        'import',
        { uploadId, rows },
        {
          jobId: uploadId,
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: true,
          removeOnFail: 100,
        },
      );
    } catch {
      await db.dealerBulkUpload.update({ where: { id: uploadId }, data: { status: 'FAILED' } });
      throw new ServiceUnavailableException('The upload queue is temporarily unavailable.');
    }
    return { id: uploadId };
  }

  async report(id: string, userId: string, uploadId: string) {
    await requireDealerRole(id, userId);
    const row = await db.dealerBulkUpload.findFirst({
      where: { id: uploadId, dealerId: id },
      include: { rows: { orderBy: { rowNumber: 'asc' } } },
    });
    if (!row) throw new NotFoundException('Upload not found.');
    return DealerBulkReportSchema.parse({
      ...row,
      recordsCreated: row.rows.filter((row) => row.listingId).length,
      warnings: row.rows.filter((row) => row.warnings.length).length,
      errors: row.rows.filter((row) => row.errors.length).length,
    });
  }

  async history(id: string, userId: string) {
    await requireDealerRole(id, userId);
    const rows = await db.dealerBulkUpload.findMany({
      where: { dealerId: id },
      orderBy: { createdAt: 'desc' },
      take: 25,
      select: { id: true },
    });
    return rows;
  }
}
