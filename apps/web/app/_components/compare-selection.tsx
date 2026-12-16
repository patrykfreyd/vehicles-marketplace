'use client';

import Link from 'next/link';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { Button } from '@vehicles-marketplace/ui-web';
import { signalCompare, toggleComparison } from '@vehicles-marketplace/utils';
import { track } from '../_lib/analytics';
import { WEB_COMPARE_LIMIT } from '@vehicles-marketplace/validation';

const CompareContext = createContext<{ ids: string[]; setIds: (ids: string[]) => void } | null>(
  null,
);

export function CompareProvider({ children }: { children: ReactNode }) {
  const [ids, setIds] = useState<string[]>([]);
  return <CompareContext.Provider value={{ ids, setIds }}>{children}</CompareContext.Provider>;
}

export function useCompareSelection() {
  const selection = useContext(CompareContext);
  if (!selection) throw new Error('CompareProvider is required');
  return selection;
}

export function compareHref(ids: string[]) {
  return ids.length ? `/compare?ids=${ids.join(',')}` : '/compare';
}

export function CompareLink({ always = false }: { always?: boolean }) {
  const { ids } = useCompareSelection();
  if (!always && !ids.length) return null;
  return (
    <Link className="underline" href={compareHref(ids)}>
      Compare cars{ids.length ? ` (${ids.length})` : ''}
    </Link>
  );
}

export function CompareToggle({ listingId }: { listingId: string }) {
  const { ids, setIds } = useCompareSelection();
  const selected = ids.includes(listingId);
  const full = !selected && ids.length >= WEB_COMPARE_LIMIT;
  return (
    <Button
      variant="secondary"
      aria-pressed={selected}
      disabled={full}
      onClick={() => {
        const next = toggleComparison(ids, listingId, WEB_COMPARE_LIMIT);
        if (next === ids) return;
        setIds(next);
        if (!selected) {
          signalCompare({ type: 'COMPARE_ADD', listingId });
          track('COMPARE_ADD', { listingId });
        }
      }}
    >
      {selected ? 'Remove from comparison' : full ? 'Comparison full' : 'Add to compare'}
    </Button>
  );
}
