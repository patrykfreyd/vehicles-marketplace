import type { ReactNode } from 'react';

export default function ResearchLayout({ children }: { children: ReactNode }) {
  return <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8">{children}</div>;
}
