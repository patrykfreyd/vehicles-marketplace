import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@vehicles-marketplace/config';
import { IMAGE_PROCESSING_QUEUE } from './image-processing.constants';
import { ImageProcessingProcessor } from './image-processing.processor';
import { buildVisionAiClient } from '@vehicles-marketplace/vehicle-intelligence';
import { VISION_AI_CLIENT } from './vision-ai/vision-ai-client.tokens';
import {
  PHOTO_HASH_BACKFILL_QUEUE,
  PhotoHashBackfillProcessor,
} from './photo-hash-backfill.processor';

@Module({
  imports: [
    BullModule.registerQueue({ name: IMAGE_PROCESSING_QUEUE }, { name: PHOTO_HASH_BACKFILL_QUEUE }),
  ],
  providers: [
    ImageProcessingProcessor,
    PhotoHashBackfillProcessor,
    {
      provide: VISION_AI_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        buildVisionAiClient({
          apiKey: config.get('OPENAI_API_KEY', { infer: true }),
          model: config.get('OPENAI_VISION_MODEL', { infer: true }),
        }),
    },
  ],
})
export class ImageProcessingModule {}
