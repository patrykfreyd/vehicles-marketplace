/** Local-only, repeatable 240-card device exercise using existing processed photos. */
import { db } from '@vehicles-marketplace/db';
import { createId } from '@vehicles-marketplace/utils';
import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';

async function main() {
  if (process.env.APP_ENV !== 'local' && process.env.APP_ENV !== 'test')
    throw new Error('Discover fixtures can only be seeded in local/test environments.');
  const derivatives = await db.derivative.findMany({
    where: { status: 'APPROVED' },
    take: 3,
    orderBy: { id: 'asc' },
  });
  const photos = (
    await Promise.all(
      (['EXTERIOR', 'INTERIOR'] as const).map((category) =>
        db.media.findMany({
          where: { status: 'DONE', mediumPath: { not: null }, category },
          take: 4,
          orderBy: { position: 'asc' },
        }),
      ),
    )
  ).flat();
  const uploadRoot = resolve(process.env.UPLOAD_ROOT ?? './.data/uploads');
  const storagePath = (relative: string) => {
    const absolute = resolve(uploadRoot, relative);
    if (!absolute.startsWith(`${uploadRoot}${sep}`))
      throw new Error('Photo path is outside UPLOAD_ROOT.');
    return absolute;
  };
  if (
    derivatives.length < 2 ||
    !photos.some((p) => p.category === 'EXTERIOR') ||
    !photos.some((p) => p.category === 'INTERIOR')
  )
    throw new Error(
      'Import at least two approved derivatives and upload/process exterior and interior photos before seeding Discover.',
    );
  const seller = await db.user.upsert({
    where: { email: 'discover-fixtures@example.com' },
    update: {},
    create: {
      id: createId('usr'),
      email: 'discover-fixtures@example.com',
      displayName: 'Discover fixture seller',
    },
  });
  const now = Date.now();
  for (let i = 0; i < 240; i++) {
    const existing = await db.listing.findFirst({
      where: { sellerId: seller.id, title: `Discover fixture ${i + 1}` },
    });
    if (existing) continue;
    const id = createId('lst');
    // Each fixture owns its copies: deleting fixture photos cannot delete a source car's assets.
    const media = await Promise.all(
      photos.map(async (photo, position) => {
        const mediaId = createId('med');
        const mediumPath = `discover-fixtures/${id}/${mediaId}-medium.webp`;
        const thumbnailPath = `discover-fixtures/${id}/${mediaId}-thumbnail.webp`;
        await mkdir(dirname(storagePath(mediumPath)), { recursive: true });
        await copyFile(storagePath(photo.mediumPath!), storagePath(mediumPath));
        await copyFile(
          storagePath(photo.thumbnailPath ?? photo.mediumPath!),
          storagePath(thumbnailPath),
        );
        return {
          id: mediaId,
          position,
          category: photo.category,
          status: 'DONE' as const,
          originalPath: mediumPath,
          mediumPath,
          thumbnailPath,
          largePath: null,
        };
      }),
    );
    await db.listing.create({
      data: {
        id,
        seller: { connect: { id: seller.id } },
        title: `Discover fixture ${i + 1}`,
        status: 'LIVE',
        pricePence: 1200000 + i * 10000,
        publishedAt: new Date(now - i * 60000),
        locationPostcodeArea: 'SW1A',
        latitude: 51.5 + (i % 20) * 0.01,
        longitude: -0.12,
        vehicle: {
          create: {
            id: createId('veh'),
            ownerId: seller.id,
            registration: 'AB12CDE',
            derivativeId: derivatives[i % derivatives.length]!.id,
            mileageMiles: 20000 + i * 100,
            firstRegisteredAt: new Date('2021-05-01'),
          },
        },
        media: {
          create: media,
        },
        priceHistory: {
          create: [
            {
              id: createId('lph'),
              pricePence: 1300000 + i * 10000,
              changedAt: new Date(now - 20 * 86400000),
            },
            {
              id: createId('lph'),
              pricePence: 1200000 + i * 10000,
              changedAt: new Date(now - (i % 4 === 0 ? 18 : 2) * 86400000),
            },
          ],
        },
      },
    });
  }
  console.log(
    'Discover fixtures ready: 240 listings with processed photos and recent/older price drops.',
  );
}
main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
