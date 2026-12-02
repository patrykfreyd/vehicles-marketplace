import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { createZodDto, ZodResponse } from 'nestjs-zod';
import {
  CollectionItemResponseSchema,
  CollectionSchema,
  CollectionsResponseSchema,
  CreateCollectionSchema,
  CreateSavedSearchSchema,
  DeleteSavedItemResponseSchema,
  RecentlyViewedRecordSchema,
  RecentlyViewedResponseSchema,
  SavedListQuerySchema,
  SavedListingPageSchema,
  SavedSearchRunResponseSchema,
  SavedSearchSchema,
  SavedSearchesResponseSchema,
  UpdateCollectionSchema,
  UpdateSavedSearchSchema,
  type CurrentUser as User,
} from '@vehicles-marketplace/validation';
import { CurrentUser, OptionalCurrentUser } from '../auth/current-user.decorator';
import { OptionalAuth } from '../auth/optional-auth.decorator';
import { SavedService } from './saved.service';

class SavedListQueryDto extends createZodDto(SavedListQuerySchema) {}
class SavedListingPageDto extends createZodDto(SavedListingPageSchema) {}
class CollectionDto extends createZodDto(CollectionSchema) {}
class CollectionsResponseDto extends createZodDto(CollectionsResponseSchema) {}
class CreateCollectionDto extends createZodDto(CreateCollectionSchema) {}
class UpdateCollectionDto extends createZodDto(UpdateCollectionSchema) {}
class CollectionItemResponseDto extends createZodDto(CollectionItemResponseSchema) {}
class SavedSearchDto extends createZodDto(SavedSearchSchema) {}
class SavedSearchesResponseDto extends createZodDto(SavedSearchesResponseSchema) {}
class CreateSavedSearchDto extends createZodDto(CreateSavedSearchSchema) {}
class UpdateSavedSearchDto extends createZodDto(UpdateSavedSearchSchema) {}
class SavedSearchRunResponseDto extends createZodDto(SavedSearchRunResponseSchema) {}
class RecentlyViewedResponseDto extends createZodDto(RecentlyViewedResponseSchema) {}
class RecentlyViewedRecordDto extends createZodDto(RecentlyViewedRecordSchema) {}
class DeleteSavedItemResponseDto extends createZodDto(DeleteSavedItemResponseSchema) {}

@Controller()
export class SavedController {
  constructor(private readonly service: SavedService) {}

  @Get('saved/likes')
  @ZodResponse({ status: 200, type: SavedListingPageDto })
  likes(@CurrentUser() user: User, @Query() query: SavedListQueryDto) {
    return this.service.likes(user.id, query);
  }

  @Get('saved/watchlist')
  @ZodResponse({ status: 200, type: SavedListingPageDto })
  watchlist(@CurrentUser() user: User, @Query() query: SavedListQueryDto) {
    return this.service.watchlist(user.id, query);
  }

  @Get('saved/recently-viewed')
  @ZodResponse({ status: 200, type: RecentlyViewedResponseDto })
  recentlyViewed(@CurrentUser() user: User) {
    return this.service.recentlyViewed(user.id);
  }

  @Post('listings/:id/view')
  @OptionalAuth()
  @HttpCode(200)
  @ZodResponse({ status: 200, type: RecentlyViewedRecordDto })
  recordView(@OptionalCurrentUser() user: User | undefined, @Param('id') id: string) {
    return this.service.recordView(user?.id, id);
  }

  @Get('collections')
  @ZodResponse({ status: 200, type: CollectionsResponseDto })
  collections(@CurrentUser() user: User) {
    return this.service.collections(user.id);
  }

  @Post('collections')
  @ZodResponse({ status: 201, type: CollectionDto })
  createCollection(@CurrentUser() user: User, @Body() body: CreateCollectionDto) {
    return this.service.createCollection(user.id, body.name);
  }

  @Patch('collections/:id')
  @ZodResponse({ status: 200, type: CollectionDto })
  renameCollection(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() body: UpdateCollectionDto,
  ) {
    return this.service.renameCollection(user.id, id, body.name);
  }

  @Delete('collections/:id')
  @ZodResponse({ status: 200, type: DeleteSavedItemResponseDto })
  deleteCollection(@CurrentUser() user: User, @Param('id') id: string) {
    return this.service.deleteCollection(user.id, id);
  }

  @Post('collections/:id/items/:listingId')
  @HttpCode(200)
  @ZodResponse({ status: 200, type: CollectionItemResponseDto })
  addCollectionItem(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Param('listingId') listingId: string,
  ) {
    return this.service.addCollectionItem(user.id, id, listingId);
  }

  @Delete('collections/:id/items/:listingId')
  @ZodResponse({ status: 200, type: CollectionItemResponseDto })
  removeCollectionItem(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Param('listingId') listingId: string,
  ) {
    return this.service.removeCollectionItem(user.id, id, listingId);
  }

  @Get('saved-searches')
  @ZodResponse({ status: 200, type: SavedSearchesResponseDto })
  savedSearches(@CurrentUser() user: User) {
    return this.service.savedSearches(user.id);
  }

  @Post('saved-searches')
  @ZodResponse({ status: 201, type: SavedSearchDto })
  createSavedSearch(@CurrentUser() user: User, @Body() body: CreateSavedSearchDto) {
    return this.service.createSavedSearch(user.id, body);
  }

  @Patch('saved-searches/:id')
  @ZodResponse({ status: 200, type: SavedSearchDto })
  updateSavedSearch(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() body: UpdateSavedSearchDto,
  ) {
    return this.service.updateSavedSearch(user.id, id, body);
  }

  @Delete('saved-searches/:id')
  @ZodResponse({ status: 200, type: DeleteSavedItemResponseDto })
  deleteSavedSearch(@CurrentUser() user: User, @Param('id') id: string) {
    return this.service.deleteSavedSearch(user.id, id);
  }

  @Get('saved-searches/:id/run')
  @ZodResponse({ status: 200, type: SavedSearchRunResponseDto })
  runSavedSearch(@CurrentUser() user: User, @Param('id') id: string) {
    return this.service.runSavedSearch(user.id, id);
  }
}
