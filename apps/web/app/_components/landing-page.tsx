import Link from 'next/link';
import type { ReactNode } from 'react';
import { buttonVariants, Card } from '@vehicles-marketplace/ui-web';
import { PageView } from './analytics';

type LandingLink = { href: string; label: string };
const navigation = [
  { href: '/buy', label: 'Buy' },
  { href: '/sell', label: 'Sell' },
  { href: '/research', label: 'Research' },
  { href: '/ai-car-finder', label: 'AI Car Finder' },
];
const information = [
  { href: '/how-it-works', label: 'How it works' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/trust', label: 'Trust' },
];

export function LandingPage({
  title,
  type = 'HOME',
  path,
  links = [],
  belowHero,
  children,
}: {
  title: string;
  type?: 'HOME' | 'SEARCH';
  path: string;
  links?: LandingLink[];
  belowHero?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <main
      className="mx-auto flex min-h-screen max-w-6xl flex-col gap-8 p-4 sm:p-8"
      data-page-type={type}
    >
      <PageView key={path} pageType={type} />
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <Link href="/" className="font-semibold">
          Vehicles Marketplace
        </Link>
        <nav className="flex flex-wrap gap-x-5 gap-y-2" aria-label="Marketplace">
          {navigation.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={item.href === path ? 'page' : undefined}
              className="hover:underline"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </header>
      <Card className="space-y-6 px-6 py-10 sm:px-10">
        <h1 className="text-4xl font-semibold">{title}</h1>
        {!!links.length && (
          <div className="flex flex-wrap gap-3">
            {links.map((item, i) => (
              <Link
                key={item.href}
                href={item.href}
                className={buttonVariants({
                  variant: i === 0 ? 'primary' : 'secondary',
                  size: 'lg',
                })}
              >
                {item.label}
              </Link>
            ))}
          </div>
        )}
        {children}
      </Card>
      {belowHero}
      <footer className="mt-auto border-t border-border pt-4">
        <nav
          className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-textMuted"
          aria-label="Marketplace information"
        >
          {information.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={item.href === path ? 'page' : undefined}
              className="hover:underline"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </footer>
    </main>
  );
}
