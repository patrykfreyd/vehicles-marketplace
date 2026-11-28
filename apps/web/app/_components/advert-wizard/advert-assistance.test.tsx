// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DraftState } from '@vehicles-marketplace/validation';
import { AdvertForm } from './forms';

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../_lib/api-client', () => ({ apiClient: { GET: get, POST: post } }));

const generated = { title: '2020 BMW 330i', description: 'Mileage: 42,000 miles' };
const regenerated = { title: 'BMW 330i', description: 'Recorded mileage: 42,000 miles' };
const ok = (data: unknown) => ({ response: { ok: true, status: 200 }, data });

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.resetAllMocks();
});

describe('seller advert generation', () => {
  it('regenerates unchanged copy immediately and confirms replacement of manually edited copy', async () => {
    get.mockResolvedValue(ok({ score: 92, items: [] }));
    post.mockResolvedValueOnce(ok(generated)).mockResolvedValue(ok(regenerated));
    const draft = { listing: { id: 'lst_advert', title: null, description: null } } as DraftState;
    render(<AdvertForm draft={draft} proceed={vi.fn()} exit={vi.fn()} />);

    const title = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Advert title' });
    const regenerate = () => screen.getByRole('button', { name: 'Regenerate advert' });
    const generate = screen.getByRole('button', { name: 'Generate advert' });
    await waitFor(() => expect((generate as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(generate);
    await waitFor(() => expect(title().value).toBe(generated.title));
    expect(post.mock.calls[0]?.[0]).toBe('/api/v1/listings/{id}/advert/generate');

    await waitFor(() => expect((regenerate() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(regenerate());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await waitFor(() => expect(title().value).toBe(regenerated.title));
    expect(post.mock.calls[1]?.[0]).toBe('/api/v1/listings/{id}/advert/regenerate');

    await waitFor(() => expect((regenerate() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.change(title(), { target: { value: 'My own title' } });
    fireEvent.click(regenerate());
    expect(screen.getByRole('alertdialog', { name: 'Replace your advert text?' })).toBeTruthy();
    expect(post).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(title().value).toBe('My own title');

    fireEvent.click(regenerate());
    fireEvent.click(screen.getByRole('button', { name: 'Regenerate' }));
    await waitFor(() => expect(title().value).toBe(regenerated.title));
    expect(post).toHaveBeenCalledTimes(3);
  }, 20_000);
});
