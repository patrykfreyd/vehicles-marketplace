import { cache, type ReactNode } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  CatalogueSlugSchema,
  ResearchPageSchema,
  type ResearchPage,
} from '@vehicles-marketplace/catalogue-types';
import { Card, SpecRows } from '@vehicles-marketplace/ui-web';
import { performanceRows, specRows } from '@vehicles-marketplace/utils';
import { JsonLd } from '../../_components/json-ld';
import { publicMetadata, readPublicPage, siteUrl } from '../../_lib/public-pages';
import { ResearchInventory } from '../_components/research-inventory';

export const dynamic = 'force-static';

export function generateStaticParams() {
  return [];
}

const getPage = cache(async (path: string) => {
  if (
    path &&
    (path.length > 800 ||
      !path.split('/').every((part) => CatalogueSlugSchema.safeParse(part).success))
  )
    notFound();
  const query = path ? `?path=${encodeURIComponent(path)}` : '';
  const page = await readPublicPage(`catalogue${query}`, ResearchPageSchema, true);
  if (!page) notFound();
  return page;
});

type Props = { params: Promise<{ catalogue?: string[] }> };

export async function generateMetadata({ params }: Props) {
  const page = await getPage((await params).catalogue?.join('/') ?? '');
  return publicMetadata(page.title, page.description, page.path);
}

const childrenHeading = {
  RESEARCH: 'Makes',
  MAKE: 'Models',
  MODEL: 'Generations',
  GENERATION: 'Derivatives',
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-xl border border-border p-5">
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function SummarySpecs({ summary }: { summary: NonNullable<ResearchPage['summary']> }) {
  function range(values?: [number, number]) {
    if (values) return values[0] === values[1] ? values[0] : values.join('–');
  }
  return (
    <>
      <Section title="Specs">
        <SpecRows rows={specRows({ 'Body styles': summary.bodyStyles, Fuels: summary.fuels })} />
      </Section>
      <Section title="Performance">
        <SpecRows
          rows={specRows({
            'Power (bhp)': range(summary.powerBhp),
            'Torque (Nm)': range(summary.torqueNm),
            '0–62 mph (seconds)': range(summary.zeroToSixtyTwoSeconds),
            'Top speed (mph)': range(summary.topSpeedMph),
          })}
        />
      </Section>
      <Section title="Dimensions">
        <SpecRows
          rows={specRows({
            'Length (mm)': range(summary.lengthMm),
            'Width (mm)': range(summary.widthMm),
            'Height (mm)': range(summary.heightMm),
            'Boot capacity (litres)': range(summary.bootCapacityLitres),
          })}
        />
      </Section>
      <Section title="Equipment">
        {summary.equipment.length ? (
          <>
            <p>Factory equipment recorded on one or more variants.</p>
            <ul className="list-disc pl-5">
              {summary.equipment.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </>
        ) : (
          <p>Factory equipment is currently unrecorded for these variants.</p>
        )}
      </Section>
      <Section title="Engines">
        {summary.engines.length ? (
          <ul className="flex flex-wrap gap-4">
            {summary.engines.map((engine) => (
              <li key={engine.path}>
                <Link href={engine.path} className="text-primary underline">
                  {engine.label}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p>Engine families are currently unrecorded for these variants.</p>
        )}
      </Section>
      <Section title="Running Costs">
        <SpecRows
          rows={specRows({
            'Combined fuel economy (UK mpg)': range(summary.combinedMpg),
            'Insurance group': range(summary.insuranceGroup),
          })}
        />
      </Section>
    </>
  );
}

function CatalogueSpecs({
  page,
  spec,
}: {
  page: ResearchPage;
  spec: NonNullable<ResearchPage['derivative']>;
}) {
  const engineRows = specRows({
    'Engine family': spec.engineFamily,
    'Engine capacity (cc)': spec.engineCapacityCc,
    Cylinders: spec.cylinders,
    Configuration: spec.configuration,
    Aspiration: spec.aspiration,
  });
  return (
    <>
      {page.type === 'DERIVATIVE' && (
        <Section title="Specs">
          <SpecRows
            rows={specRows({
              'Body style': spec.bodyStyle,
              Fuel: spec.fuel,
              Transmission: spec.transmissions,
              Drivetrain: spec.drivetrainManufacturerName ?? spec.drivetrain,
              Doors: spec.doors,
              Seats: spec.seats,
            })}
          />
        </Section>
      )}
      <Section title="Performance">
        <SpecRows rows={performanceRows(spec)} />
      </Section>
      {page.type === 'DERIVATIVE' && (
        <>
          <Section title="Dimensions">
            <SpecRows
              rows={specRows({
                'Length (mm)': spec.lengthMm,
                'Width (mm)': spec.widthMm,
                'Height (mm)': spec.heightMm,
                'Boot capacity (litres)': spec.bootCapacityLitres,
              })}
            />
          </Section>
          <Section title="Equipment">
            {page.equipment?.length ? (
              <SpecRows
                rows={page.equipment.map(({ name, fitment }) => [
                  name,
                  fitment === 'STANDARD' ? 'Standard' : 'Optional',
                ])}
              />
            ) : (
              <p>Factory equipment is currently unrecorded for this variant.</p>
            )}
          </Section>
        </>
      )}
      <Section title={page.type === 'ENGINE' ? 'Engine specs' : 'Engines'}>
        <SpecRows rows={engineRows} />
        {page.engine && (
          <Link className="text-primary underline" href={page.engine.path}>
            Explore the {page.engine.label} engine
          </Link>
        )}
      </Section>
      {!!page.reliability?.length && (
        <Section title="Reliability">
          <div className="divide-y divide-border">
            {page.reliability.map((note) => (
              <article key={note.id} className="space-y-1 py-3">
                <h3 className="font-semibold">{note.title}</h3>
                <p className="whitespace-pre-line">{note.body}</p>
                <p className="text-sm text-textMuted">
                  Source{' '}
                  {note.source.url ? (
                    <a className="underline" href={note.source.url}>
                      {note.source.name}
                    </a>
                  ) : (
                    note.source.name
                  )}
                </p>
              </article>
            ))}
          </div>
        </Section>
      )}
      <Section title="Running Costs">
        <SpecRows
          rows={specRows({
            'Combined fuel economy (UK mpg)': spec.combinedMpg,
            'Insurance group': spec.insuranceGroup,
          })}
        />
      </Section>
    </>
  );
}

export default async function Page({ params }: Props) {
  const page = await getPage((await params).catalogue?.join('/') ?? '');
  const spec = page.derivative;
  const heading = childrenHeading[page.type as keyof typeof childrenHeading];
  return (
    <main
      className="space-y-6"
      data-page-type={page.type === 'ENGINE' ? 'RESEARCH' : page.type}
      data-catalogue-id={page.catalogueId}
    >
      <PageView
        pageType={page.type === 'ENGINE' ? 'RESEARCH' : page.type}
        catalogueId={page.catalogueId}
        dimensions={{
          makeId: page.type === 'MAKE' ? page.catalogueId : undefined,
          modelId: page.type === 'MODEL' ? page.catalogueId : undefined,
          generationId: page.type === 'GENERATION' ? page.catalogueId : undefined,
          derivativeId: page.type === 'DERIVATIVE' ? page.catalogueId : undefined,
        }}
      />
      {spec && page.type === 'DERIVATIVE' && (
        <JsonLd
          value={{
            '@context': 'https://schema.org',
            '@type': ['Product', 'Vehicle'],
            name: page.title,
            description: page.description,
            url: siteUrl(page.path),
            brand: { '@type': 'Brand', name: page.breadcrumb[1]?.label },
            model: page.breadcrumb[2]?.label,
            bodyType: spec.bodyStyle,
            fuelType: spec.fuel,
            vehicleTransmission: spec.transmissions.length
              ? spec.transmissions.join(', ')
              : undefined,
            driveWheelConfiguration: spec.drivetrain,
            numberOfDoors: spec.doors,
            seatingCapacity: spec.seats,
          }}
        />
      )}
      <nav aria-label="Breadcrumb" className="flex flex-wrap gap-3 text-sm text-textMuted">
        <Link href="/" className="underline">
          Home
        </Link>
        {page.breadcrumb.map((item) => (
          <Link key={item.path} href={item.path} className="underline">
            {item.label}
          </Link>
        ))}
        <span aria-current="page">{page.title}</span>
      </nav>
      <header className="space-y-3 border-b border-border pb-5">
        <h1 className="text-4xl font-semibold">{page.title}</h1>
        <p className="max-w-3xl text-textMuted">{page.description}</p>
        {page.type === 'RESEARCH' && (
          <Link href="/research/articles" className="text-primary underline">
            Car reviews and guides
          </Link>
        )}
      </header>
      {page.type !== 'RESEARCH' && (
        <Section title="Overview">
          {spec ? (
            <p>
              {[
                spec.name,
                page.breadcrumb[3]?.label,
                spec.drivetrainManufacturerName ?? spec.drivetrain,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          ) : (
            <p>
              {page.summary?.variantCount}{' '}
              {page.summary?.variantCount === 1 ? 'variant' : 'variants'} in the catalogue.
            </p>
          )}
        </Section>
      )}
      {heading && (
        <Section title={heading}>
          {page.children.length ? (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {page.children.map((item) => (
                <li key={item.path}>
                  <Link href={item.path} className="block rounded-lg focus-visible:outline-2">
                    <Card className="p-4 font-medium hover:bg-surface">{item.label}</Card>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p>There are no published makes yet.</p>
          )}
        </Section>
      )}
      {page.summary && <SummarySpecs summary={page.summary} />}
      {spec && <CatalogueSpecs page={page} spec={spec} />}
      {page.search && (
        <ResearchInventory key={page.path} filters={page.search} derivativeId={spec?.id} />
      )}
    </main>
  );
}
import { PageView } from '../../_components/analytics';
