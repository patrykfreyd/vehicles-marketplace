import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { createZodDto, ZodResponse } from 'nestjs-zod';
import { z } from 'zod';
import {
  ReliabilityNoteRequestSchema,
  ReliabilityNoteSchema,
  ReliabilityReviewSchema,
} from '@vehicles-marketplace/catalogue-types';
import { AdminGuard } from '../auth/admin.guard';
import { ReliabilityService } from './reliability.service';

class NoteDto extends createZodDto(ReliabilityNoteSchema) {}
class NoteListDto extends createZodDto(z.array(ReliabilityNoteSchema)) {}
class NoteInputDto extends createZodDto(ReliabilityNoteRequestSchema) {}
class NoteReviewDto extends createZodDto(ReliabilityReviewSchema) {}

@Controller('catalogue-admin')
@UseGuards(AdminGuard)
export class ReliabilityController {
  constructor(private readonly service: ReliabilityService) {}

  @Get('derivatives/:id/reliability')
  @ZodResponse({ status: 200, type: NoteListDto })
  list(@Param('id') id: string) {
    return this.service.list(id);
  }

  @Post('derivatives/:id/reliability')
  @ZodResponse({ status: 201, type: NoteDto })
  create(@Param('id') id: string, @Body() body: NoteInputDto) {
    return this.service.create(id, body);
  }

  @Patch('reliability/:id')
  @ZodResponse({ status: 200, type: NoteDto })
  review(@Param('id') id: string, @Body() body: NoteReviewDto) {
    return this.service.review(id, body);
  }
}
