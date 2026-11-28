import { z } from 'zod';
import { CreateVehicleRequestSchema } from './create-vehicle-request';

/**
 * plans/11-vehicle-listing-data-model.md §8 — `PATCH /vehicles/:id`: the
 * same seller-suppliable condition/history fields as creation, all
 * optional. `vehicleLookupId` stays out (a `Vehicle` is never re-pointed
 * at a different lookup after creation).
 */
export const UpdateVehicleRequestSchema = CreateVehicleRequestSchema.omit({
  vehicleLookupId: true,
})
  .partial()
  .extend({
    ukSupplied: z.boolean().optional(),
    imported: z.boolean().optional(),
    accidentDeclared: z.boolean().optional(),
    firstRegisteredAt: CreateVehicleRequestSchema.shape.firstRegisteredAt.nullable(),
    ownersCount: CreateVehicleRequestSchema.shape.ownersCount.nullable(),
    serviceHistoryType: CreateVehicleRequestSchema.shape.serviceHistoryType.nullable(),
    conditionNotes: CreateVehicleRequestSchema.shape.conditionNotes.nullable(),
    tyreCondition: CreateVehicleRequestSchema.shape.tyreCondition.nullable(),
    keysCount: CreateVehicleRequestSchema.shape.keysCount.nullable(),
    recentMaintenanceNotes: CreateVehicleRequestSchema.shape.recentMaintenanceNotes.nullable(),
    additionalNotes: z.string().trim().max(4_000).nullable().optional(),
  });

export type UpdateVehicleRequest = z.infer<typeof UpdateVehicleRequestSchema>;
