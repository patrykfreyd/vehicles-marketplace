import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Redis from 'ioredis';
import type { Env } from '@vehicles-marketplace/config';
import { DAY_MS, db } from '@vehicles-marketplace/db';
import { MAX_MESSAGE_LENGTH } from '@vehicles-marketplace/validation';
import { VehicleAi } from '@vehicles-marketplace/vehicle-intelligence';
import { REDIS } from '../../common/redis/redis.module';
import { consumeRollingLimit } from '../../common/redis/rolling-limit';
import { advertCopyOptions, advertVehicleInclude } from '../advert-assistance/advert-copy';
import { requireConversation } from './conversation-access';

export function renderReply(facts: Record<string, string>, factIds: string[]) {
  const lines: string[] = [];
  let length = 0;
  for (const id of new Set(factIds)) {
    if (!Object.hasOwn(facts, id)) continue;
    const fact = facts[id]!;
    // Include whole facts so that truncation cannot change their meaning.
    if (length + fact.length + 1 > MAX_MESSAGE_LENGTH - 100) continue;
    length += fact.length + 1;
    lines.push(fact);
  }
  return lines.length
    ? `Thanks for your message. Here’s what I have recorded for the car:\n\n${lines.join('\n')}`
    : 'Thanks for your message. I’ll need to check that and get back to you.';
}

@Injectable()
export class DraftReplyService {
  private readonly ai: VehicleAi;

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    config: ConfigService<Env, true>,
  ) {
    this.ai = new VehicleAi({
      APP_ENV: config.get('APP_ENV', { infer: true }),
      OPENAI_API_KEY: config.get('OPENAI_API_KEY', { infer: true }),
      OPENAI_DETAIL_MODEL: config.get('OPENAI_DETAIL_MODEL', { infer: true }),
    });
  }

  async suggest(userId: string, id: string) {
    const conversation = await requireConversation(id, userId);
    if (conversation.sellerId !== userId)
      throw new ForbiddenException('Only the seller can draft a reply.');
    const [listing, message] = await Promise.all([
      db.listing.findUniqueOrThrow({
        where: { id: conversation.listingId },
        include: { vehicle: { include: advertVehicleInclude } },
      }),
      db.message.findFirst({
        where: {
          conversationId: id,
          senderId: conversation.buyerId,
          type: 'TEXT',
          body: { not: '' },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { body: true },
      }),
    ]);
    if (!message) throw new ConflictException('There is no buyer message to reply to yet.');
    if (!(await consumeRollingLimit(this.redis, `MESSAGE_DRAFT:${userId}`, DAY_MS, 30))) {
      throw new HttpException(
        'You have reached 30 reply drafts in 24 hours. Try again later or write your reply manually.',
        429,
      );
    }
    const options = advertCopyOptions(listing, listing.vehicle);
    const facts = options ? { model: `Vehicle: ${options.name}`, ...options.facts } : {};
    try {
      const factIds = await this.ai.selectReplyFacts(facts, message.body);
      return { suggestedReply: renderReply(facts, factIds) };
    } catch {
      throw new ServiceUnavailableException(
        'Reply drafting is temporarily unavailable. You can write your reply manually.',
      );
    }
  }
}
