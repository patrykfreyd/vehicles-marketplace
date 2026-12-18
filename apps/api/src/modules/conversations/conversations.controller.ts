import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOkResponse, ApiProduces } from '@nestjs/swagger';
import {
  ConversationSchema,
  DraftReplySchema,
  MarkMessagesReadSchema,
  MAX_MESSAGE_IMAGE_BYTES,
  MAX_MESSAGE_LENGTH,
  MessageHistoryQuerySchema,
  MessageHistorySchema,
  SentMessageSchema,
  MessagesReadSchema,
  SendMessageSchema,
  StartConversationSchema,
  type CurrentUser as User,
} from '@vehicles-marketplace/validation';
import { createZodDto, ZodResponse } from 'nestjs-zod';
import { CurrentUser } from '../auth/current-user.decorator';
import { EmailVerifiedGuard } from '../auth/email-verified.guard';
import { ConversationsService } from './conversations.service';
import { DraftReplyService } from './draft-reply.service';

class StartConversationDto extends createZodDto(StartConversationSchema) {}
class ConversationDto extends createZodDto(ConversationSchema) {}
class MessageHistoryQueryDto extends createZodDto(MessageHistoryQuerySchema) {}
class MessageHistoryDto extends createZodDto(MessageHistorySchema) {}
class SendMessageDto extends createZodDto(SendMessageSchema) {}
class SentMessageDto extends createZodDto(SentMessageSchema) {}
class MarkMessagesReadDto extends createZodDto(MarkMessagesReadSchema) {}
class MessagesReadDto extends createZodDto(MessagesReadSchema) {}
class DraftReplyDto extends createZodDto(DraftReplySchema) {}

@Controller('conversations')
export class ConversationsController {
  constructor(
    private readonly conversations: ConversationsService,
    private readonly drafts: DraftReplyService,
  ) {}

  @Post()
  @HttpCode(200)
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: ConversationDto })
  start(@CurrentUser() user: User, @Body() { listingId }: StartConversationDto) {
    return this.conversations.start(user.id, listingId);
  }

  @Get()
  @ZodResponse({ status: 200, type: [ConversationDto] })
  list(@CurrentUser() user: User) {
    return this.conversations.list(user.id);
  }

  @Get(':id/messages')
  @ZodResponse({ status: 200, type: MessageHistoryDto })
  history(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Query() { before }: MessageHistoryQueryDto,
  ) {
    return this.conversations.history(user.id, id, before);
  }

  @Post(':id/messages')
  @UseGuards(EmailVerifiedGuard)
  @UseInterceptors(
    FileInterceptor('attachments', {
      limits: {
        fileSize: MAX_MESSAGE_IMAGE_BYTES,
        files: 1,
        fields: 1,
        fieldSize: MAX_MESSAGE_LENGTH * 4,
      },
    }),
  )
  @ApiConsumes('application/json', 'multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        body: { type: 'string', maxLength: MAX_MESSAGE_LENGTH },
        attachments: {
          type: 'string',
          format: 'binary',
          description: 'One photo, multipart uploads only.',
        },
      },
    },
  })
  @ZodResponse({ status: 201, type: SentMessageDto })
  send(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() { body }: SendMessageDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.conversations.send(user.id, id, body, file);
  }

  @Post(':id/read')
  @HttpCode(200)
  @ZodResponse({ status: 200, type: MessagesReadDto })
  read(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() { through }: MarkMessagesReadDto,
  ) {
    return this.conversations.read(user.id, id, through);
  }

  @Post(':id/draft-reply')
  @HttpCode(200)
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: DraftReplyDto })
  draft(@CurrentUser() user: User, @Param('id') id: string) {
    return this.drafts.suggest(user.id, id);
  }

  @Get(':id/attachments/:attachmentId')
  @ApiProduces('image/jpeg')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  @Header('Cache-Control', 'private, no-store')
  async attachment(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Param('attachmentId') attachmentId: string,
  ) {
    const { buffer, mimeType } = await this.conversations.attachment(user.id, id, attachmentId);
    return new StreamableFile(buffer, { type: mimeType });
  }
}
