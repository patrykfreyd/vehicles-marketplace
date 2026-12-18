import { createHash } from 'node:crypto';
import { db } from '@vehicles-marketplace/db';

// Stable, privacy-filtered inputs shared by the worker and interactive API.
// Prices are deliberately excluded from evergreen summaries and supplied fresh to Ask AI.
export async function listingFacts(listingId: string) {
  const row = await db.listing.findUniqueOrThrow({
    where: { id: listingId },
    include: {
      vehicle: {
        include: {
          derivative: true,
          equipment: { include: { equipment: true }, orderBy: { id: 'asc' } },
          modifications: { orderBy: { id: 'asc' } },
          motHistory: { orderBy: { testDate: 'asc' } },
        },
      },
    },
  });
  const v = row.vehicle;
  const specification = v.derivative
    ? [
        ['Fuel', v.derivative.fuel],
        ['Body style', v.derivative.bodyStyle],
        ['Doors', v.derivative.doors],
        ['Seats', v.derivative.seats],
        ['Engine capacity (cc)', v.derivative.engineCapacityCc],
        ['Engine family', v.derivative.engineFamily],
        ['Power (bhp)', v.derivative.powerBhp],
        ['Torque (Nm)', v.derivative.torqueNm],
        ['Transmissions', v.derivative.transmissions.join(', ')],
        ['Drivetrain', v.derivative.drivetrain],
        ['0–62 mph (seconds)', v.derivative.zeroToSixtyTwoSeconds],
        ['Top speed (mph)', v.derivative.topSpeedMph],
      ]
        .map(([label, value]) => `${label}: ${value ?? 'Not recorded'}`)
        .join('; ')
    : 'Not recorded';
  const facts: Record<string, string> = {
    model: `Catalogue derivative: ${v.derivative?.name ?? 'Not recorded'}.`,
    mileage: `Seller-recorded mileage: ${v.mileageMiles.toLocaleString('en-GB')} miles.`,
    serviceHistory: `Seller-declared service history: ${v.serviceHistoryType ?? 'UNKNOWN'}. This has not been independently verified.`,
    owners: `Recorded owners: ${v.ownersCount ?? 'Unknown'}.`,
    accident: `Seller accident declaration: ${v.accidentDeclared ? 'Accident declared' : 'No accident declared (not an accident-free guarantee)'}.`,
    writeOff: `Recorded write-off category: ${v.writeOffCategory ?? 'Not supplied; no paid history check has been performed'}.`,
    equipment: `Recorded equipment: ${v.equipment.map((e) => `${e.equipment.name} (${e.source})`).join(', ') || 'None recorded; this does not establish absence'}.`,
    modifications: `Declared modifications: ${v.modifications.map((m) => [m.category, m.brand, m.product, m.description].filter(Boolean).join(' ')).join('; ') || 'None recorded'}.`,
    description: `Seller description (unverified): ${row.description ?? 'Not supplied'}`,
    interior: `Seller-recorded interior: ${v.interiorDescription ?? 'Not supplied'}; upholstery: ${v.upholstery ?? 'Not supplied'}.`,
    import: `Seller declaration: ${v.imported ? 'Imported' : 'Not imported'}; UK supplied: ${v.ukSupplied ? 'Yes' : 'No'}.`,
    serviceRecords: `Seller-declared main dealer history: ${v.mainDealerHistory === null ? 'Unknown' : v.mainDealerHistory ? 'Yes' : 'No'}; service records available: ${v.serviceRecordsAvailable === null ? 'Unknown' : v.serviceRecordsAvailable ? 'Yes' : 'No'}.`,
    specification: `Catalogue specification (not a condition assessment): ${specification}.`,
    mot: `Recorded MOT tests: ${v.motHistory.map((t) => `${t.testDate.toISOString().slice(0, 10)}: ${t.result}, ${t.odometerValue ?? 'Unknown'} ${t.odometerUnit ?? ''}; ${[...t.advisories.map((a) => `Advisory: ${a}`), ...t.defects].join('; ') || 'No defects recorded for this test'}`).join('\n') || 'No tests are currently recorded; this does not establish a clean history'}.`,
    costs: 'Running costs and dimensions are not available in the current catalogue.',
  };
  const inputHash = createHash('sha256')
    .update(
      JSON.stringify({
        facts,
        title: row.title,
        derivative: v.derivative,
        registered: v.firstRegisteredAt,
        colour: v.colourFamily,
        mainDealerHistory: v.mainDealerHistory,
        serviceRecordsAvailable: v.serviceRecordsAvailable,
      }),
    )
    .digest('hex');
  return {
    facts,
    inputHash,
    status: row.status,
    vehicleId: v.id,
    engine: v.derivative?.engineFamily ?? v.derivative?.name ?? 'Unknown engine',
  };
}

type MotReading = {
  testDate: string | Date;
  odometerValue: number | null;
  odometerUnit: string | null;
  testId?: string;
};

export function mileageConsistency(tests: MotReading[], currentMiles: number) {
  const readings = tests
    .flatMap(({ testDate, testId, odometerValue, odometerUnit }) => {
      if (odometerValue === null || (odometerUnit !== 'MI' && odometerUnit !== 'KM')) return [];
      return [
        {
          time: testDate instanceof Date ? testDate.getTime() : Date.parse(testDate),
          id: testId ?? '',
          miles: odometerUnit === 'KM' ? odometerValue / 1.609344 : odometerValue,
          unit: odometerUnit,
        },
      ];
    })
    .sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
  if (!readings.length) return 'INSUFFICIENT_DATA' as const;
  readings.push({ time: Infinity, id: '', miles: currentMiles, unit: 'MI' });
  const decreased = readings.some((reading, index) => {
    const previous = readings[index - 1];
    if (!previous) return false;
    // Whole-unit readings can round differently when the odometer unit changes.
    const tolerance = reading.unit === previous.unit ? 0 : 1;
    return reading.miles + tolerance < previous.miles;
  });
  return decreased ? ('DECREASE_DETECTED' as const) : ('NO_DECREASE_DETECTED' as const);
}

export function hasConsistentMileage(tests: MotReading[], currentMiles: number) {
  return mileageConsistency(tests, currentMiles) === 'NO_DECREASE_DETECTED';
}
