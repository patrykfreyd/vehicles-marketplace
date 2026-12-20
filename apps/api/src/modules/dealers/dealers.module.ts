import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { DEALER_BULK_QUEUE } from '@vehicles-marketplace/validation';
import { AuthModule } from '../auth/auth.module';
import { SearchModule } from '../search/search.module';
import { SellerPerformanceModule } from '../seller-performance/seller-performance.module';
import { ConversationsModule } from '../conversations/conversations.module';
import { DealersController } from './dealers.controller';
import { DealersService } from './dealers.service';
import { CompaniesHouseService } from './companies-house.service';
import { ReviewsService } from './reviews.service';
import { BulkUploadService } from './bulk-upload.service';
import { DealerPerformanceService } from './dealer-performance.service';

@Module({
  imports: [
    AuthModule,
    BullModule.registerQueue({ name: DEALER_BULK_QUEUE }),
    SearchModule,
    SellerPerformanceModule,
    ConversationsModule,
  ],
  controllers: [DealersController],
  providers: [
    DealersService,
    CompaniesHouseService,
    ReviewsService,
    BulkUploadService,
    DealerPerformanceService,
  ],
})
export class DealersModule {}
