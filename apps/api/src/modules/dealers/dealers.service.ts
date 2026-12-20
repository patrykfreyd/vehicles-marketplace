import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@vehicles-marketplace/config';
import { EmailService } from '../auth/email/email.service';
import { db, Prisma } from '@vehicles-marketplace/db';
import { createId } from '@vehicles-marketplace/utils';
import {
  DealerInviteRoleSchema,
  type CurrentUser,
  type DealerProfileInputSchema,
  type DealerInviteSchema,
} from '@vehicles-marketplace/validation';
import type { z } from 'zod';
import { CompaniesHouseService } from './companies-house.service';
import { ConversationsGateway } from '../conversations/conversations.gateway';
import { lockDealer, requireDealerRole } from './dealer-access';

const visibleReview = { hiddenAt: null, deletedAt: null };

export async function publicDealer(id: string) {
  const [dealer, groups] = await Promise.all([
    db.dealer.findUnique({ where: { id } }),
    db.review.groupBy({
      by: ['rating'],
      where: { dealerId: id, ...visibleReview },
      _count: { _all: true },
    }),
  ]);
  if (!dealer) throw new NotFoundException('Dealer not found.');
  const reviewCount = groups.reduce((total, group) => total + group._count._all, 0);
  const rating = reviewCount
    ? groups.reduce((total, group) => total + group.rating * group._count._all, 0) / reviewCount
    : null;
  return {
    ...dealer,
    verifiedAt: dealer.verifiedAt?.toISOString() ?? null,
    rating,
    reviewCount,
    ratingDistribution: [5, 4, 3, 2, 1].map((rating) => ({
      rating,
      count: groups.find((group) => group.rating === rating)?._count._all ?? 0,
    })),
  };
}

@Injectable()
export class DealersService {
  private readonly logger = new Logger(DealersService.name);
  constructor(
    private readonly companiesHouse: CompaniesHouseService,
    private readonly gateway: ConversationsGateway,
    private readonly email: EmailService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async create(user: CurrentUser, input: z.infer<typeof DealerProfileInputSchema>) {
    const id = createId('dlr');
    await db.dealer.create({
      data: {
        id,
        ...input,
        staff: { create: { id: createId('dst'), userId: user.id, role: 'OWNER' } },
      },
    });
    return publicDealer(id);
  }

  async memberships(userId: string) {
    const rows = await db.dealerStaff.findMany({
      where: { userId },
      include: { dealer: true },
      orderBy: { joinedAt: 'asc' },
    });
    return rows.map((row) => ({
      dealerId: row.dealerId,
      role: row.role,
      businessName: row.dealer.businessName,
    }));
  }

  async update(id: string, userId: string, input: z.infer<typeof DealerProfileInputSchema>) {
    await db.$transaction(async (tx) => {
      await lockDealer(tx, id);
      await requireDealerRole(id, userId, ['OWNER'], tx);
      const current = await tx.dealer.findUniqueOrThrow({ where: { id } });
      await tx.dealer.update({
        where: { id },
        data: {
          ...input,
          ...(current.businessName !== input.businessName
            ? { companiesHouseNumber: null, verifiedAt: null }
            : {}),
        },
      });
    });
    return publicDealer(id);
  }

  async verify(id: string, userId: string, number: string) {
    await requireDealerRole(id, userId, ['OWNER']);
    const dealer = await db.dealer.findUniqueOrThrow({ where: { id } });
    await this.companiesHouse.verify(number, dealer.businessName);
    try {
      await db.$transaction(async (tx) => {
        await lockDealer(tx, id);
        await requireDealerRole(id, userId, ['OWNER'], tx);
        const changed = await tx.dealer.updateMany({
          where: { id, businessName: dealer.businessName },
          data: { companiesHouseNumber: number, verifiedAt: new Date() },
        });
        if (!changed.count)
          throw new ConflictException('Business details changed. Try verification again.');
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException(
          'This company number is already registered to another dealership.',
        );
      throw error;
    }
    return publicDealer(id);
  }

  async staff(id: string, userId: string) {
    await requireDealerRole(id, userId);
    const rows = await db.dealerStaff.findMany({
      where: { dealerId: id },
      include: { user: { select: { displayName: true, email: true } } },
      orderBy: { joinedAt: 'asc' },
    });
    return rows.map((row) => ({ userId: row.userId, role: row.role, ...row.user }));
  }

  async invite(id: string, userId: string, input: z.infer<typeof DealerInviteSchema>) {
    const invitation = await db.$transaction(async (tx) => {
      await lockDealer(tx, id);
      const actor = await requireDealerRole(id, userId, ['OWNER', 'MANAGER'], tx);
      if (actor.role === 'MANAGER' && input.role !== 'STAFF')
        throw new ForbiddenException('Managers can invite staff only.');
      const email = input.email.toLowerCase();
      if (
        await tx.dealerStaff.findFirst({
          where: { dealerId: id, user: { email: { equals: email, mode: 'insensitive' } } },
        })
      )
        throw new ConflictException('That account is already a member.');
      const existing = await tx.dealerInvitation.findUnique({
        where: { dealerId_email: { dealerId: id, email } },
      });
      if (existing?.role === 'MANAGER' && actor.role === 'MANAGER')
        throw new ForbiddenException('Only owners can manage manager invitations.');
      const expiresAt = new Date(Date.now() + 7 * 86400000);
      const invitation = await tx.dealerInvitation.upsert({
        where: { dealerId_email: { dealerId: id, email } },
        create: { id: createId('din'), dealerId: id, email, role: input.role, expiresAt },
        update: { role: input.role, expiresAt },
        include: { dealer: true },
      });
      return this.invitationDto(invitation);
    });
    try {
      await this.email.sendNotificationEmail(
        invitation.email,
        'Invitation to join a dealership',
        invitation.businessName +
          ' has invited you to join as ' +
          invitation.role.toLowerCase() +
          '. Sign in or register with this email, verify your email address and accept the invitation in your dealer dashboard within seven days.',
        new URL('/dealers', this.config.get('APP_URL', { infer: true })).href,
      );
    } catch {
      this.logger.warn('Unable to deliver dealer invitation email for ' + invitation.id);
    }
    return invitation;
  }

  private invitationDto(invitation: {
    id: string;
    dealerId: string;
    dealer: { businessName: string };
    email: string;
    role: string;
    expiresAt: Date;
  }) {
    return {
      id: invitation.id,
      dealerId: invitation.dealerId,
      businessName: invitation.dealer.businessName,
      email: invitation.email,
      role: DealerInviteRoleSchema.parse(invitation.role),
      expiresAt: invitation.expiresAt.toISOString(),
    };
  }

  async invitations(user: CurrentUser) {
    if (!user.emailVerified) return [];
    const rows = await db.dealerInvitation.findMany({
      where: { email: user.email.toLowerCase(), expiresAt: { gt: new Date() } },
      include: { dealer: true },
    });
    return rows.map((row) => this.invitationDto(row));
  }

  async dealerInvitations(id: string, userId: string) {
    const actor = await requireDealerRole(id, userId, ['OWNER', 'MANAGER']);
    const rows = await db.dealerInvitation.findMany({
      where: {
        dealerId: id,
        expiresAt: { gt: new Date() },
        ...(actor.role === 'MANAGER' ? { role: 'STAFF' } : {}),
      },
      include: { dealer: true },
    });
    return rows.map((row) => this.invitationDto(row));
  }

  async revokeInvitation(id: string, userId: string, invitationId: string) {
    await db.$transaction(async (tx) => {
      await lockDealer(tx, id);
      const actor = await requireDealerRole(id, userId, ['OWNER', 'MANAGER'], tx);
      const removed = await tx.dealerInvitation.deleteMany({
        where: {
          id: invitationId,
          dealerId: id,
          ...(actor.role === 'MANAGER' ? { role: 'STAFF' } : {}),
        },
      });
      if (!removed.count) throw new NotFoundException('Invitation not found.');
    });
    return { id: invitationId };
  }

  async accept(user: CurrentUser, id: string) {
    if (!user.emailVerified)
      throw new ForbiddenException('Verify your email before accepting an invitation.');
    const invitation = await db.dealerInvitation.findUnique({ where: { id } });
    if (!invitation) throw new NotFoundException('Invitation not found.');
    await db.$transaction(async (tx) => {
      await lockDealer(tx, invitation.dealerId);
      const current = await tx.dealerInvitation.findFirst({
        where: { id, email: user.email.toLowerCase(), expiresAt: { gt: new Date() } },
      });
      if (!current) throw new NotFoundException('Invitation not found or expired.');
      const role = DealerInviteRoleSchema.parse(current.role);
      await tx.review.updateMany({
        where: { dealerId: current.dealerId, reviewerId: user.id, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      await tx.reviewHelpfulVote.deleteMany({
        where: { userId: user.id, review: { dealerId: current.dealerId } },
      });
      await tx.dealerStaff.upsert({
        where: { dealerId_userId: { dealerId: current.dealerId, userId: user.id } },
        create: { id: createId('dst'), dealerId: current.dealerId, userId: user.id, role },
        update: {},
      });
      await tx.dealerInvitation.delete({ where: { id } });
    });
    return { id: invitation.dealerId };
  }

  async manageStaff(id: string, actorId: string, targetId: string, role?: 'MANAGER' | 'STAFF') {
    await db.$transaction(async (tx) => {
      await lockDealer(tx, id);
      const actor = await requireDealerRole(id, actorId, ['OWNER', 'MANAGER'], tx);
      const target = await tx.dealerStaff.findUnique({
        where: { dealerId_userId: { dealerId: id, userId: targetId } },
      });
      if (!target) throw new NotFoundException('Staff member not found.');
      if (
        target.role === 'OWNER' ||
        (actor.role === 'MANAGER' && (target.role !== 'STAFF' || role === 'MANAGER'))
      )
        throw new ForbiddenException('You cannot manage this staff member.');
      if (actorId === targetId)
        throw new BadRequestException('You cannot change your own membership here.');
      if (role) await tx.dealerStaff.update({ where: { id: target.id }, data: { role } });
      else await tx.dealerStaff.delete({ where: { id: target.id } });
    });
    if (!role) this.gateway.disconnectUser(targetId);
    return { id: targetId };
  }

  async inventory(id: string, userId: string, page: number) {
    await requireDealerRole(id, userId);
    const where = { dealerId: id };
    const [total, rows] = await Promise.all([
      db.listing.count({ where }),
      db.listing.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * 25,
        take: 25,
        include: { vehicle: { select: { registration: true, mileageMiles: true } } },
      }),
    ]);
    return {
      total,
      page,
      items: rows.map((row) => ({
        id: row.id,
        title: row.title,
        registration: row.vehicle.registration,
        mileageMiles: row.vehicle.mileageMiles,
        status: row.status,
        pricePence: row.pricePence,
      })),
    };
  }
}
