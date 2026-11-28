import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { IS_PUBLIC_KEY } from '../auth/public.decorator';
import { SavedController } from './saved.controller';
import type { SavedService } from './saved.service';

describe('SavedController', () => {
  it('keeps every saved-items endpoint private', () => {
    for (const method of [
      'likes',
      'watchlist',
      'recentlyViewed',
      'recordView',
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
    }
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
