import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { ViewingNotificationsModule } from '../notifications/viewing-notifications';
import { ArrangementsController } from './arrangements.controller';
import { ArrangementsService } from './arrangements.service';
import { ConversationsController } from './conversations.controller';
import { ConversationsGateway } from './conversations.gateway';
import { ConversationsService } from './conversations.service';
import { DraftReplyService } from './draft-reply.service';

@Module({
  imports: [NotificationsModule, ViewingNotificationsModule],
  controllers: [ConversationsController, ArrangementsController],
  providers: [ConversationsGateway, ConversationsService, DraftReplyService, ArrangementsService],
  exports: [ConversationsGateway],
})
export class ConversationsModule {}
