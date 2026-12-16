import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { createZodDto, ZodResponse } from 'nestjs-zod';
import {
  DiscoverRequestSchema,
  DiscoverResponseSchema,
  HomeRecommendationsSchema,
  SavedStateSchema,
  SavedStatesRequestSchema,
  SavedStatesResponseSchema,
  type CurrentUser as User,
} from '@vehicles-marketplace/validation';
import { CurrentUser, OptionalCurrentUser } from '../auth/current-user.decorator';
import { OptionalAuth } from '../auth/optional-auth.decorator';
import { Public } from '../auth/public.decorator';
import { DiscoverService } from './discover.service';

class FeedQueryDto extends createZodDto(DiscoverRequestSchema) {}
class FeedDto extends createZodDto(DiscoverResponseSchema) {}
class HomeRecommendationsDto extends createZodDto(HomeRecommendationsSchema) {}
class SavedDto extends createZodDto(SavedStateSchema) {}
class SavedQueryDto extends createZodDto(SavedStatesRequestSchema) {}
class SavedStatesDto extends createZodDto(SavedStatesResponseSchema) {}

@Controller()
export class DiscoverController {
  constructor(private readonly service: DiscoverService) {}
  @Public()
  @OptionalAuth()
  @Get('discover/feed')
  @Header('Cache-Control', 'private, no-store')
  @ZodResponse({ status: 200, type: FeedDto })
  feed(@Query() query: FeedQueryDto, @OptionalCurrentUser() user?: User) {
    return this.service.feed(query, user?.id);
  }

  @Public()
  @OptionalAuth()
  @Get('recommendations/home')
  @Header('Cache-Control', 'private, no-store')
  @ZodResponse({ status: 200, type: HomeRecommendationsDto })
  homeRecommendations(@OptionalCurrentUser() user?: User) {
    return this.service.homeRecommendations(user?.id);
  }

  @Post('discover/saved-state')
  @HttpCode(200)
  @ZodResponse({ status: 200, type: SavedStatesDto })
  saved(@CurrentUser() user: User, @Body() body: SavedQueryDto) {
    return this.service.savedStates(user.id, body.listingIds);
  }

  @Post('listings/:id/like')
  @HttpCode(200)
  @ZodResponse({ status: 200, type: SavedDto })
  like(@CurrentUser() user: User, @Param('id') id: string) {
    return this.service.save(user.id, id, 'like', true);
  }
  @Delete('listings/:id/like')
  @ZodResponse({ status: 200, type: SavedDto })
  unlike(@CurrentUser() user: User, @Param('id') id: string) {
    return this.service.save(user.id, id, 'like', false);
  }
  @Post('listings/:id/watch')
  @HttpCode(200)
  @ZodResponse({ status: 200, type: SavedDto })
  watch(@CurrentUser() user: User, @Param('id') id: string) {
    return this.service.save(user.id, id, 'watch', true);
  }
  @Delete('listings/:id/watch')
  @ZodResponse({ status: 200, type: SavedDto })
  unwatch(@CurrentUser() user: User, @Param('id') id: string) {
    return this.service.save(user.id, id, 'watch', false);
  }
}
