import type { ReactNode } from 'react';
import type { DraftStorage } from '@vehicles-marketplace/advert-wizard';
export type { WizardStepProps as StepProps } from '@vehicles-marketplace/advert-wizard';

export const storage: DraftStorage = {
  read: (key) => window.localStorage.getItem(key),
  write: (key, value) => window.localStorage.setItem(key, value),
  remove: (key) => window.localStorage.removeItem(key),
};

export function Alert({ children }: { children: ReactNode }) {
  return children ? (
    <p role="alert" className="text-sm text-error">
      {children}
    </p>
  ) : null;
}
