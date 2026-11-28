import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CompareExperience } from '../_components/compare-experience';

export const metadata: Metadata = { title: 'Compare cars | Vehicles Marketplace' };

export default function ComparePage() {
  return (
    <Suspense
      fallback={
        <main className="p-6">
          <p role="status">Loading comparison…</p>
        </main>
      }
    >
      <CompareExperience />
    </Suspense>
  );
}
