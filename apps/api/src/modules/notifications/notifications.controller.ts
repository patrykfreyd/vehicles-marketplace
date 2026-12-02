import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Put, Query } from '@nestjs/common';
import { db } from '@vehicles-marketplace/db';
import {
  NotificationListQuerySchema,
  NotificationPageSchema,
  NotificationPreferenceSchema,
  NotificationScheduleSchema,
  NotificationSettingsSchema,
  NotificationUnreadSchema,
  RegisterDeviceTokenSchema,
  RemoveDeviceTokenSchema,
  type CurrentUser as User,
} from '@vehicles-marketplace/validation';
import { createZodDto, ZodResponse } from 'nestjs-zod';
import { CurrentUser } from '../auth/current-user.decorator';
import { NotificationsService } from './notifications.service';

class ListQueryDto extends createZodDto(NotificationListQuerySchema) {}
class NotificationPageDto extends createZodDto(NotificationPageSchema) {}
class NotificationUnreadDto extends createZodDto(NotificationUnreadSchema) {}
class NotificationSettingsDto extends createZodDto(NotificationSettingsSchema) {}
class NotificationPreferenceDto extends createZodDto(NotificationPreferenceSchema) {}
class NotificationScheduleDto extends createZodDto(NotificationScheduleSchema) {}
class RegisterDeviceTokenDto extends createZodDto(RegisterDeviceTokenSchema) {}
class RemoveDeviceTokenDto extends createZodDto(RemoveDeviceTokenSchema) {}

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ZodResponse({ status: 200, type: NotificationPageDto })
  list(@CurrentUser() user: User, @Query() query: ListQueryDto) {
    return this.notifications.list(user.id, query.before);
  }

  @Get('unread')
  @ZodResponse({ status: 200, type: NotificationUnreadDto })
  async unread(@CurrentUser() user: User) {
    return { unreadCount: await this.notifications.unread(user.id) };
  }

  @Patch(':id/read')
  @ZodResponse({ status: 200, type: NotificationUnreadDto })
  read(@CurrentUser() user: User, @Param('id') id: string) {
    return this.notifications.read(user.id, id);
  }

  @Get('settings')
  @ZodResponse({ status: 200, type: NotificationSettingsDto })
  async settings(@CurrentUser() user: User) {
    const [preferences, schedule] = await Promise.all([
      this.notifications.preferences(user.id),
      this.notifications.schedule(user.id),
    ]);
    return { preferences, schedule };
  }

  @Put('settings/preference')
  @ZodResponse({ status: 200, type: NotificationPreferenceDto })
  preference(@CurrentUser() user: User, @Body() input: NotificationPreferenceDto) {
    return this.notifications.updatePreference(user.id, input);
  }

  @Put('settings/schedule')
  @ZodResponse({ status: 200, type: NotificationScheduleDto })
  schedule(@CurrentUser() user: User, @Body() input: NotificationScheduleDto) {
    return this.notifications.updateSchedule(user.id, input);
  }

  @Put('device-token')
  @HttpCode(204)
  async registerDevice(
    @CurrentUser() user: User,
    @Body() { token, platform }: RegisterDeviceTokenDto,
  ) {
    await db.deviceToken.upsert({
      where: { token },
      create: { userId: user.id, token, platform },
      update: { userId: user.id, platform },
    });
  }

  @Delete('device-token')
  @HttpCode(204)
  async removeDevice(@CurrentUser() user: User, @Body() { token }: RemoveDeviceTokenDto) {
    await db.deviceToken.deleteMany({ where: { token, userId: user.id } });
  }
}
