import {
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type Redis from 'ioredis';
import type { Env } from '@vehicles-marketplace/config';
import { db } from '@vehicles-marketplace/db';
import type { StorageService } from '@vehicles-marketplace/storage';
import {
  VehicleAi,
  buildVisionAiClient,
  type VisionAiClient,
} from '@vehicles-marketplace/vehicle-intelligence';
import type { CurrentUser } from '@vehicles-marketplace/validation';
import { REDIS } from '../../common/redis/redis.module';
import { STORAGE_SERVICE } from '../../common/storage/storage.tokens';
import { ListingsService } from '../listings/listings.service';
import { MediaService } from '../media/media.service';
import { advertCopyOptions, advertVehicleInclude, renderAdvertCopy } from './advert-copy';
import { advertCompleteness } from './advert-completeness';

const LIMIT = 20;
const DAY_MS = 24 * 60 * 60 * 1000;
const CONSUME_ADVERT_GENERATION = `
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[3]) then return 0 end
redis.call('ZADD', KEYS[1], now, ARGV[4])
redis.call('PEXPIRE', KEYS[1], window)
return 1`;

@Injectable()
export class AdvertAssistanceService {
  private readonly logger = new Logger(AdvertAssistanceService.name);
  private readonly ai: VehicleAi;
  private readonly vision: VisionAiClient;
  private readonly visionAvailable: boolean;

  constructor(
    private readonly listings: ListingsService,
    private readonly media: MediaService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
    config: ConfigService<Env, true>,
  ) {
    const apiKey = config.get('OPENAI_API_KEY', { infer: true });
    const environment = config.get('APP_ENV', { infer: true });
    this.ai = new VehicleAi({
      APP_ENV: environment,
      OPENAI_API_KEY: apiKey,
      OPENAI_DETAIL_MODEL: config.get('OPENAI_DETAIL_MODEL', { infer: true }),
    });
    this.vision = buildVisionAiClient({
      apiKey,
      model: config.get('OPENAI_VISION_MODEL', { infer: true }),
    });
    this.visionAvailable = Boolean(apiKey) || environment !== 'production';
  }

  async generate(user: CurrentUser, id: string, regenerate: boolean) {
    const listing = await this.listings.requireOwnedListingForMutation(id, user);
    const vehicle = await db.vehicle.findUnique({
      where: { id: listing.vehicleId },
      include: advertVehicleInclude,
    });
    if (!vehicle) throw new NotFoundException('Vehicle not found');
    const options = advertCopyOptions(listing, vehicle);
    if (!options)
      throw new ConflictException('Confirm the vehicle specification before generating an advert.');

    const allowed = await this.redis.eval(
      CONSUME_ADVERT_GENERATION,
      1,
      `ADVERT_GENERATION:${user.id}:${id}`,
      Date.now(),
      DAY_MS,
      LIMIT,
      randomUUID(),
    );
    if (allowed !== 1) {
      throw new HttpException(
        'You have reached 20 advert generations for this listing in 24 hours. Try again later or edit the advert manually.',
        429,
      );
    }

    const suggestion = await this.ai
      .selectAdvert(options.titles, options.facts, regenerate)
      .then((selection) => renderAdvertCopy(options, selection))
      .catch(() => {
        this.logger.warn('Advert generation provider unavailable or returned an invalid result');
        throw new ServiceUnavailableException(
          'Advert generation is temporarily unavailable. Try again or enter your advert manually.',
        );
      });
    const result = await db.listing.updateMany({
      where: { id },
      data: { lastGeneratedAdvert: suggestion },
    });
    if (!result.count) throw new NotFoundException('Listing no longer exists');
    return suggestion;
  }

  async completeness(user: CurrentUser, id: string) {
    const listing = await this.listings.requireOwnedListingForMutation(id, user);
    const [vehicle, coverage] = await Promise.all([
      db.vehicle.findUnique({
        where: { id: listing.vehicleId },
        include: { derivative: { select: { status: true } } },
      }),
      this.media.coverageForListing(id),
    ]);
    if (!vehicle) throw new NotFoundException('Vehicle not found');
    return advertCompleteness(listing, vehicle, coverage);
  }

  async suggestCover(user: CurrentUser, id: string) {
    await this.listings.requireOwnedListingForMutation(id, user);
    const rows = await db.media.findMany({
      where: {
        listingId: id,
        OR: [
          { status: 'DONE', category: 'EXTERIOR', thumbnailPath: { not: null } },
          { isCoverPhoto: true },
        ],
      },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
      select: { id: true, status: true, category: true, thumbnailPath: true, isCoverPhoto: true },
    });
    const candidates = rows.flatMap(({ id: mediaId, status, category, thumbnailPath }) =>
      status === 'DONE' && category === 'EXTERIOR' && thumbnailPath
        ? [{ mediaId, thumbnailPath }]
        : [],
    );
    if (!candidates.length)
      throw new ConflictException('Add a processed exterior photo before suggesting a cover.');
    if (!this.visionAvailable)
      throw new ServiceUnavailableException(
        'AI cover selection is unavailable. You can choose a cover photo manually.',
      );

    let coverMediaId: string;
    try {
      const images = await Promise.all(
        candidates.map(({ thumbnailPath }) => this.storage.download(thumbnailPath)),
      );
      const candidate = candidates[await this.vision.selectCover(images)];
      if (!candidate) throw new Error('The cover candidate is invalid');
      coverMediaId = candidate.mediaId;
    } catch {
      this.logger.warn(
        'Cover selection could not read the photo candidates or obtain a valid result',
      );
      throw new ServiceUnavailableException(
        'AI cover selection is temporarily unavailable. Try again or choose a cover photo manually.',
      );
    }
    await this.media.applyCover(id, coverMediaId, {
      previousCoverId: rows.find((row) => row.isCoverPhoto)?.id ?? null,
    });
    return { coverMediaId };
  }
}
