import { Module } from '@nestjs/common';
import { ConversationsModule } from '../conversations/conversations.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ModerationController, ModerationAdminController } from './moderation.controller';
import { ModerationService } from './moderation.service';

@Module({
  imports: [NotificationsModule, ConversationsModule],
  controllers: [ModerationController, ModerationAdminController],
  providers: [ModerationService],
})
export class ModerationModule {}
