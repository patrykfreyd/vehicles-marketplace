import { type Prisma } from '@vehicles-marketplace/db';
import { normalizeRegistration } from '@vehicles-marketplace/validation';
import type { DvlaClient, DvlaVehicleData } from './dvla-client';
import { FakeDvlaClient } from './dvla-client.fake';
import { mapDvlaFuelType } from './fuel-mapping';

export function dvlaLookupFields(
  client: DvlaClient,
  registration: string,
  vehicle: DvlaVehicleData,
) {
  return {
    registration,
    registrationVerified:
      !(client instanceof FakeDvlaClient) &&
      normalizeRegistration(vehicle.registrationNumber) === registration,
    dvlaMake: vehicle.make,
    dvlaYearOfManufacture: vehicle.yearOfManufacture,
    dvlaEngineCapacityCc: vehicle.engineCapacityCc,
    dvlaFuel: mapDvlaFuelType(vehicle.fuelType) ?? undefined,
    dvlaColour: vehicle.colour,
    dvlaTaxStatus: vehicle.taxStatus,
    dvlaMotStatus: vehicle.motStatus,
    dvlaMotExpiryDate: vehicle.motExpiryDate ? new Date(vehicle.motExpiryDate) : undefined,
    dvlaRawResponse: (vehicle.raw ?? {}) as Prisma.InputJsonValue,
  };
}

export function lookupVehicleFields(lookup: {
  id: string;
  registration: string;
  registrationVerified: boolean;
  dvlaTaxStatus?: string | null;
  dvlaMotStatus?: string | null;
  dvlaMotExpiryDate?: Date | null;
}) {
  return {
    vehicleLookupId: lookup.id,
    registration: lookup.registration,
    registrationVerified: lookup.registrationVerified,
    dvlaTaxStatus: lookup.dvlaTaxStatus,
    dvlaMotStatus: lookup.dvlaMotStatus,
    dvlaMotExpiryDate: lookup.dvlaMotExpiryDate,
  };
}
