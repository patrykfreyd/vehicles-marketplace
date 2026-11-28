// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DraftDetailsSchema } from '@vehicles-marketplace/validation';
import {
  useDraftForm,
  type DetailsFields,
  type DraftStorage,
} from '@vehicles-marketplace/advert-wizard';

describe('advert draft form recovery', () => {
  it('restores mid-step edits, including an invalid field, without affecting another draft', async () => {
    const device = new Map<string, string>();
    const storage: DraftStorage = {
      read: (key) => device.get(key) ?? null,
      write: (key, value) => {
        device.set(key, value);
      },
      remove: (key) => {
        device.delete(key);
      },
    };
    const serverValues: DetailsFields = {
      mileage: '',
      owners: '',
      firstRegistered: '',
      serviceHistory: '',
      conditionNotes: '',
      tyreCondition: '',
      keysCount: '',
      recentMaintenanceNotes: '',
      additionalNotes: '',
    };
    const mount = (id: string) =>
      renderHook(() => useDraftForm(DraftDetailsSchema, serverValues, storage, id, 'details'));
    const opening = mount('first-draft');
    await waitFor(() => expect(opening.result.current.ready).toBe(true));
    act(() => {
      const { setValue } = opening.result.current.form;
      setValue('mileage', '18342');
      setValue('owners', 'still checking');
      setValue('serviceHistory', 'FULL');
      setValue('firstRegistered', '2022-09-22');
      setValue('conditionNotes', 'Small mark near the boot');
      setValue('tyreCondition', 'WORN');
      setValue('keysCount', '2');
      setValue('recentMaintenanceNotes', 'Oil changed in June');
      setValue('additionalNotes', 'Second key included');
    });
    opening.unmount();

    const resumed = mount('first-draft');
    const independent = mount('other-draft');
    await waitFor(() =>
      expect(resumed.result.current.ready && independent.result.current.ready).toBe(true),
    );
    expect(resumed.result.current.form.getValues()).toEqual({
      mileage: '18342',
      owners: 'still checking',
      serviceHistory: 'FULL',
      firstRegistered: '2022-09-22',
      conditionNotes: 'Small mark near the boot',
      tyreCondition: 'WORN',
      keysCount: '2',
      recentMaintenanceNotes: 'Oil changed in June',
      additionalNotes: 'Second key included',
    });
    expect(resumed.result.current.form.getFieldState('owners').invalid).toBe(true);
    expect(independent.result.current.form.getValues()).toEqual(serverValues);
  });
});
