import { createContext, useContext, useState, type ReactNode } from 'react';
import { Link } from 'expo-router';
import { Button, rnStyle, useTheme } from '@vehicles-marketplace/ui-mobile';
import { signalCompare, toggleComparison } from '@vehicles-marketplace/utils';
import { track } from '../lib/analytics';
import { MOBILE_COMPARE_LIMIT } from '@vehicles-marketplace/validation';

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

export function CompareLink({ always = false }: { always?: boolean }) {
  const { ids } = useCompareSelection();
  const { tokens } = useTheme();
  if (!always && !ids.length) return null;
  return (
    <Link
      href="/compare"
      style={rnStyle({ color: tokens.primary, textDecorationLine: 'underline' })}
    >
      Compare cars{ids.length ? ` (${ids.length})` : ''}
    </Link>
  );
}

export function CompareToggle({ listingId }: { listingId: string }) {
  const { ids, setIds } = useCompareSelection();
  const selected = ids.includes(listingId);
  const full = !selected && ids.length >= MOBILE_COMPARE_LIMIT;
  return (
    <Button
      variant="secondary"
      accessibilityState={{ selected, disabled: full }}
      disabled={full}
      onPress={() => {
        const next = toggleComparison(ids, listingId, MOBILE_COMPARE_LIMIT);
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
