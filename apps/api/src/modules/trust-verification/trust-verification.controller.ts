import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { db } from '@vehicles-marketplace/db';
import { isVerifiedVehicle } from '@vehicles-marketplace/utils';
import {
  IdentitySessionSchema,
  IdentityStatusSchema,
  PhoneVerificationConfirmSchema,
  PhoneVerificationRequestSchema,
  PhoneVerificationStatusSchema,
  ProvenanceResultSchema,
  VehicleDecodeResultSchema,
  VehicleHistoryRequestSchema,
  VehicleVerificationOverrideSchema,
  VehicleVerificationStatusSchema,
  type CurrentUser as User,
} from '@vehicles-marketplace/validation';
import { createZodDto, ZodResponse } from 'nestjs-zod';
import { AdminGuard } from '../auth/admin.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { EmailVerifiedGuard } from '../auth/email-verified.guard';
import { PaidVerificationService } from './paid-verification.service';
import { PhoneVerificationService } from './phone-verification.service';

class PhoneRequestDto extends createZodDto(PhoneVerificationRequestSchema) {}
class PhoneConfirmDto extends createZodDto(PhoneVerificationConfirmSchema) {}
class PhoneStatusDto extends createZodDto(PhoneVerificationStatusSchema) {}
class IdentityStatusDto extends createZodDto(IdentityStatusSchema) {}
class IdentitySessionDto extends createZodDto(IdentitySessionSchema) {}
class VehicleHistoryRequestDto extends createZodDto(VehicleHistoryRequestSchema) {}
class ProvenanceResultDto extends createZodDto(ProvenanceResultSchema) {}
class VehicleDecodeResultDto extends createZodDto(VehicleDecodeResultSchema) {}
class OverrideDto extends createZodDto(VehicleVerificationOverrideSchema) {}
class VehicleVerificationStatusDto extends createZodDto(VehicleVerificationStatusSchema) {}

@Controller('users/me')
export class UserVerificationController {
  constructor(
    private readonly phone: PhoneVerificationService,
    private readonly paid: PaidVerificationService,
  ) {}

  @Get('phone')
  @ZodResponse({ status: 200, type: PhoneStatusDto })
  phoneStatus(@CurrentUser() user: User) {
    return this.phone.status(user.id);
  }

  @Post('phone/verify-request')
  @HttpCode(204)
  requestPhone(@CurrentUser() user: User, @Body() input: PhoneRequestDto) {
    return this.phone.send(user.id, input.phoneNumber);
  }

  @Post('phone/verify-confirm')
  @ZodResponse({ status: 200, type: PhoneStatusDto })
  confirmPhone(@CurrentUser() user: User, @Body() input: PhoneConfirmDto) {
    return this.phone.confirm(user.id, input.code);
  }

  @Get('identity')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: IdentityStatusDto })
  identityStatus(@CurrentUser() user: User) {
    return this.paid.identityStatus(user.id);
  }

  @Post('identity/session')
  @Header('Cache-Control', 'no-store')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: IdentitySessionDto })
  startIdentity(@CurrentUser() user: User) {
    return this.paid.startIdentity(user.id);
  }
}

@Controller('admin/vehicle-verification')
@UseGuards(AdminGuard)
export class VehicleVerificationController {
  constructor(private readonly paid: PaidVerificationService) {}

  @Post('provenance')
  @ZodResponse({ status: 200, type: ProvenanceResultDto })
  provenance(@CurrentUser() user: User, @Body() input: VehicleHistoryRequestDto) {
    return this.paid.provenance(user.id, input);
  }

  @Post('decode')
  @ZodResponse({ status: 200, type: VehicleDecodeResultDto })
  decode(@CurrentUser() user: User, @Body() input: VehicleHistoryRequestDto) {
    return this.paid.decode(user.id, input);
  }

  @Patch(':vehicleId/override')
  @ZodResponse({ status: 200, type: VehicleVerificationStatusDto })
  async override(@Param('vehicleId') vehicleId: string, @Body() input: OverrideDto) {
    const [vehicle] = await db.vehicle.updateManyAndReturn({
      where: { id: vehicleId },
      data: { manualVerificationOverride: input.override },
      select: {
        manualVerificationOverride: true,
        registrationVerified: true,
        mileageConsistencyFlag: true,
      },
    });
    if (!vehicle) throw new NotFoundException('Vehicle not found.');
    return { verifiedVehicle: isVerifiedVehicle(vehicle) };
  }
}
