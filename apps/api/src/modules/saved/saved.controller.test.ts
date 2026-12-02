import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { IS_PUBLIC_KEY } from '../auth/public.decorator';
import { OPTIONAL_AUTH_KEY } from '../auth/optional-auth.decorator';
import { SavedController } from './saved.controller';
import type { SavedService } from './saved.service';

describe('SavedController', () => {
  it('keeps every saved-items endpoint private', () => {
    for (const method of [
      'likes',
      'watchlist',
      'recentlyViewed',
      'collections',
      'createCollection',
      'renameCollection',
      'deleteCollection',
      'addCollectionItem',
      'removeCollectionItem',
      'savedSearches',
      'createSavedSearch',
      'updateSavedSearch',
      'deleteSavedSearch',
      'runSavedSearch',
    ] as const) {
      expect(Reflect.getMetadata(IS_PUBLIC_KEY, SavedController.prototype[method])).toBeUndefined();
      expect(
        Reflect.getMetadata(OPTIONAL_AUTH_KEY, SavedController.prototype[method]),
      ).toBeUndefined();
    }
  });

  it('records a guest view without assigning it to a buyer account', () => {
    const recordView = vi.fn();
    const controller = new SavedController({ recordView } as unknown as SavedService);
    expect(Reflect.getMetadata(OPTIONAL_AUTH_KEY, SavedController.prototype.recordView)).toBe(true);
    controller.recordView(undefined, 'lst_a');
    expect(recordView).toHaveBeenCalledWith(undefined, 'lst_a');
  });

  it('takes ownership only from the authenticated user', () => {
    const addCollectionItem = vi.fn();
    const controller = new SavedController({ addCollectionItem } as unknown as SavedService);
    controller.addCollectionItem(
      {
        id: 'usr_a',
        email: 'a@example.com',
        emailVerified: true,
        displayName: 'A',
        isAdmin: false,
      },
      'col_a',
      'lst_a',
    );
    expect(addCollectionItem).toHaveBeenCalledWith('usr_a', 'col_a', 'lst_a');
  });
});
