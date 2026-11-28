import { z } from 'zod';

export const TyreConditionSchema = z.enum(['GOOD', 'WORN', 'NEEDS_REPLACEMENT']);
export const TYRE_CONDITION_LABELS = {
  GOOD: 'Good',
  WORN: 'Worn',
  NEEDS_REPLACEMENT: 'Needs replacement',
} as const;
