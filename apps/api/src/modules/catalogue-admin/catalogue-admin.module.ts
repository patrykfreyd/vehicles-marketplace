import { Module } from '@nestjs/common';
import { CatalogueAdminController } from './catalogue-admin.controller';
import { CatalogueAdminService } from './catalogue-admin.service';
import { ReliabilityController } from './reliability.controller';
import { ReliabilityService } from './reliability.service';

@Module({
  controllers: [CatalogueAdminController, ReliabilityController],
  providers: [CatalogueAdminService, ReliabilityService],
})
export class CatalogueAdminModule {}
