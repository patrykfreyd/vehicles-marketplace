import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { createZodDto, ZodResponse } from 'nestjs-zod';
import {
  DiscoverRequestSchema,
  DiscoverResponseSchema,
  SavedStateSchema,
  SavedStatesRequestSchema,
  SavedStatesResponseSchema,
  type CurrentUser as User,
} from '@vehicles-marketplace/validation';
import { CurrentUser } from '../auth/current-user.decorator';
import { Public } from '../auth/public.decorator';
import { DiscoverService } from './discover.service';

class FeedQueryDto extends createZodDto(DiscoverRequestSchema) {}
class FeedDto extends createZodDto(DiscoverResponseSchema) {}
class SavedDto extends createZodDto(SavedStateSchema) {}
class SavedQueryDto extends createZodDto(SavedStatesRequestSchema) {}
class SavedStatesDto extends createZodDto(SavedStatesResponseSchema) {}

@Controller()
export class DiscoverController {
  constructor(private readonly service: DiscoverService) {}
  @Public()
  @Get('discover/feed')
  @ZodResponse({ status: 200, type: FeedDto })
  feed(@Query() query: FeedQueryDto) {
    return this.service.feed(query);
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
