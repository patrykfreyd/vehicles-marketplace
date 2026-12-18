import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PaidVerificationService } from './paid-verification.service';
import { PhoneVerificationService } from './phone-verification.service';
import {
  UserVerificationController,
  VehicleVerificationController,
} from './trust-verification.controller';

@Module({
  imports: [AuthModule],
  controllers: [UserVerificationController, VehicleVerificationController],
  providers: [PhoneVerificationService, PaidVerificationService],
})
export class TrustVerificationModule {}
