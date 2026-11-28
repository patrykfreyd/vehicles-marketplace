import { z } from 'zod';

/**
 * Catalogue entities use stable, human-readable slug IDs (`bmw`,
 * `bmw-m4`, `bmw-m4-g82`, `bmw-m4-g82-competition-xdrive`), never a
 * displayed name treated as the identifier — see
 * plans/03-shared-types-validation.md §5 and idea doc §29. Lowercase
 * ASCII words joined by single hyphens, matching the idea doc's own
 * examples.
 */
export const CatalogueSlugSchema = z
  .string()
  .min(1)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'must be a lowercase-hyphenated slug, e.g. "bmw-m4-g82"');

export type CatalogueSlug = z.infer<typeof CatalogueSlugSchema>;

export function slugifyPart(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function catalogueChildSegment(id: string, parentId: string): string {
  const prefix = `${parentId}-`;
  return id.startsWith(prefix) ? id.slice(prefix.length) : id;
}

export function researchDerivativePath(
  makeId: string,
  modelId: string,
  generationId: string,
  derivativeId: string,
): string {
  const model = catalogueChildSegment(modelId, makeId);
  const generation = catalogueChildSegment(generationId, modelId);
  const derivative = catalogueChildSegment(derivativeId, generationId);
  const variant = derivative === model ? model : `${model}-${derivative}`;
  return `/research/${makeId}/${model}/${generation}/${variant}`;
}
