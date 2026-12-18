import { Body, Controller, Header, HttpCode, Post } from '@nestjs/common';
import { ZodResponse } from 'nestjs-zod';
import { OptionalAuth } from '../auth/optional-auth.decorator';
import { OptionalCurrentUser } from '../auth/current-user.decorator';
import type { CurrentUser } from '@vehicles-marketplace/validation';
import { Public } from '../auth/public.decorator';
import { SearchRequestDto, SearchResponseDto } from './dto/search.dto';
import { SearchService } from './search.service';

/**
 * plans/13-search-filtering.md §7 — `POST /search`, not `GET`: the full
 * filter payload (equipment arrays, a bounding box) is unwieldy as query
 * params, and this endpoint was never meant to be a bookmarkable URL on
 * its own (a shareable search URL is Plan 15/19's own front-end concern,
 * layered on top of this API). Public — browsing listings never requires
 * a session (same convention as the `CatalogueController` this replaces).
 */
@Controller('search')
export class SearchController {
  constructor(private readonly service: SearchService) {}

  @Public()
  @OptionalAuth()
  @Header('Cache-Control', 'private, no-store')
  @Post()
  @HttpCode(200)
  @ZodResponse({ status: 200, type: SearchResponseDto })
  async search(@Body() body: SearchRequestDto, @OptionalCurrentUser() user?: CurrentUser) {
    return this.service.search(body, undefined, undefined, user?.id);
  }
}
