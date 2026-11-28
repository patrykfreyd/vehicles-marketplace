import { Module } from '@nestjs/common';
import { EditorialService } from './editorial.service';
import { PublicPagesService } from './public-pages.service';
import { ArticleAdminController, ResearchController } from './research.controller';
import { ResearchService } from './research.service';

@Module({
  controllers: [ResearchController, ArticleAdminController],
  providers: [ResearchService, EditorialService, PublicPagesService],
})
export class ResearchModule {}
