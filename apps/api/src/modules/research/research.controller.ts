import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { createZodDto, ZodResponse } from 'nestjs-zod';
import { z } from 'zod';
import {
  MarketPricesSchema,
  ResearchPageSchema,
  ResearchPathQuerySchema,
} from '@vehicles-marketplace/catalogue-types';
import {
  ArticleInputSchema,
  ArticleSchema,
  ArticleSummarySchema,
  PublicListingPageSchema,
  SitemapEntrySchema,
  type CurrentUser as User,
} from '@vehicles-marketplace/validation';
import { AdminGuard } from '../auth/admin.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { Public } from '../auth/public.decorator';
import { EditorialService } from './editorial.service';
import { PublicPagesService } from './public-pages.service';
import { ResearchService } from './research.service';

class ResearchPathDto extends createZodDto(ResearchPathQuerySchema) {}
class ResearchPageDto extends createZodDto(ResearchPageSchema) {}
class MarketPricesDto extends createZodDto(MarketPricesSchema) {}
class ArticleDto extends createZodDto(ArticleSchema) {}
class ArticleListDto extends createZodDto(z.array(ArticleSummarySchema)) {}
class ArticleInputDto extends createZodDto(ArticleInputSchema) {}
class PublicListingDto extends createZodDto(PublicListingPageSchema) {}
class SitemapDto extends createZodDto(z.array(SitemapEntrySchema)) {}

@Controller('research')
@Public()
export class ResearchController {
  constructor(
    private readonly research: ResearchService,
    private readonly editorial: EditorialService,
    private readonly pages: PublicPagesService,
  ) {}

  @Get('catalogue')
  @ZodResponse({ status: 200, type: ResearchPageDto })
  async catalogue(@Query() query: ResearchPathDto) {
    const page = await this.research.catalogue(query.path);
    if (!page) throw new NotFoundException('Catalogue page not found');
    return page;
  }

  @Get('market-prices/:id')
  @ZodResponse({ status: 200, type: MarketPricesDto })
  prices(@Param('id') id: string) {
    return this.research.marketPrices(id);
  }

  @Get('articles')
  @ZodResponse({ status: 200, type: ArticleListDto })
  articles() {
    return this.editorial.list(true);
  }

  @Get('articles/:slug')
  @ZodResponse({ status: 200, type: ArticleDto })
  article(@Param('slug') slug: string) {
    return this.editorial.get(slug, true);
  }

  @Get('listings/:id')
  @ZodResponse({ status: 200, type: PublicListingDto })
  listing(@Param('id') id: string) {
    return this.pages.listing(id);
  }

  @Get('sitemap')
  @ZodResponse({ status: 200, type: SitemapDto })
  sitemap() {
    return this.pages.sitemap();
  }
}

@Controller('admin/articles')
@UseGuards(AdminGuard)
export class ArticleAdminController {
  constructor(private readonly editorial: EditorialService) {}

  @Get()
  @ZodResponse({ status: 200, type: ArticleListDto })
  list() {
    return this.editorial.list(false);
  }

  @Get(':slug')
  @ZodResponse({ status: 200, type: ArticleDto })
  get(@Param('slug') slug: string) {
    return this.editorial.get(slug, false);
  }

  @Post()
  @ZodResponse({ status: 201, type: ArticleDto })
  create(@CurrentUser() user: User, @Body() input: ArticleInputDto) {
    return this.editorial.save(user.id, input);
  }

  @Patch(':slug')
  @ZodResponse({ status: 200, type: ArticleDto })
  update(@CurrentUser() user: User, @Param('slug') slug: string, @Body() input: ArticleInputDto) {
    return this.editorial.save(user.id, input, slug);
  }
}
