import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Media } from '@vehicles-marketplace/validation';
import { PhotoViewer } from './photo-viewer';

afterEach(cleanup);
const media = Array.from({ length: 7 }, (_, i) => ({
  id: `${i}`,
  category: i < 4 ? 'EXTERIOR' : 'INTERIOR',
  position: i,
  status: 'DONE',
  largeUrl: `/large-${i}.webp`,
  mediumUrl: `/medium-${i}.webp`,
  originalUrl: `/original-${i}.jpg`,
})) as Media[];
describe('PhotoViewer', () => {
  it('starts on a selected cover in its own category', () => {
    render(
      <PhotoViewer media={media.map((photo) => ({ ...photo, isCoverPhoto: photo.id === '6' }))} />,
    );
    expect(screen.getByAltText('interior photo 1').getAttribute('src')).toBe('/large-6.webp');
  });

  it('remembers independent gallery positions and renders processed variants', () => {
    render(<PhotoViewer media={media} />);
    fireEvent.click(screen.getByLabelText('Next photo'));
    fireEvent.click(screen.getByLabelText('Next photo'));
    expect(screen.getByAltText('exterior photo 3').getAttribute('src')).toBe('/large-2.webp');
    fireEvent.click(screen.getByRole('button', { name: 'Interior (3)' }));
    fireEvent.click(screen.getByLabelText('Next photo'));
    expect(screen.getByAltText('interior photo 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Exterior (4)' }));
    expect(screen.getByText('Exterior 3/4')).toBeTruthy();
    fireEvent.keyDown(screen.getByLabelText('Vehicle photos'), { key: 'ArrowRight' });
    expect(screen.getByText('Exterior 4/4')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Interior (3)' }));
    expect(screen.getByText('Interior 2/3')).toBeTruthy();
  });
  it('handles empty galleries and clamps positions when photos are removed', () => {
    const { rerender } = render(<PhotoViewer media={media} />);
    fireEvent.click(screen.getByLabelText('Next photo'));
    rerender(<PhotoViewer media={media.slice(0, 1)} />);
    expect(screen.getByText('Exterior 1/1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Interior (0)' }));
    expect(screen.getByText('No interior photos available.')).toBeTruthy();
    expect(screen.getByText('Interior 0/0')).toBeTruthy();
  });
});
