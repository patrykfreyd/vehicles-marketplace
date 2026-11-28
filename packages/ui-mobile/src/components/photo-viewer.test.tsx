import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Image, View } from 'react-native';
import type { Media } from '@vehicles-marketplace/validation';
import { PhotoViewer } from './photo-viewer';
import { Button } from './button';

jest.mock('../theme/theme-provider', () => ({
  useTheme: () => ({ tokens: { text: '#000', primary: '#111', background: '#fff' } }),
}));
const media = Array.from({ length: 7 }, (_, i) => ({
  id: `${i}`,
  category: i < 4 ? 'EXTERIOR' : 'INTERIOR',
  position: i,
  status: 'DONE',
  largeUrl: `/large-${i}.webp`,
  mediumUrl: `/medium-${i}.webp`,
  originalUrl: `/original-${i}.jpg`,
})) as Media[];
let renderer: ReactTestRenderer;
beforeEach(() => {
  jest.spyOn(Image, 'prefetch').mockResolvedValue(true);
});
afterEach(async () => {
  if (renderer) await act(async () => renderer.unmount());
  jest.restoreAllMocks();
});
async function press(label: string) {
  await act(async () =>
    renderer.root
      .findAllByType(Button)
      .find((b) => b.props.children === label)!
      .props.onPress(),
  );
}
describe('Mobile PhotoViewer', () => {
  it('remembers independent positions across taps and swipes and preloads processed variants', async () => {
    await act(async () => {
      renderer = create(<PhotoViewer media={media} />);
    });
    await press('Next');
    await press('Next');
    expect(renderer.root.findByType(Image).props.source.uri).toBe('/medium-2.webp');
    await press('Interior');
    await press('Next');
    expect(renderer.root.findByType(Image).props.accessibilityLabel).toBe('interior photo 2');
    await press('Exterior');
    expect(renderer.root.findByType(Image).props.accessibilityLabel).toBe('exterior photo 3');
    const swipe = renderer.root.findAllByType(View).find((v) => v.props.testID === 'photo-swipe')!;
    await act(async () => swipe.props.onTouchStart({ nativeEvent: { pageX: 200 } }));
    await act(async () => swipe.props.onTouchEnd({ nativeEvent: { pageX: 50 } }));
    expect(renderer.root.findByType(Image).props.accessibilityLabel).toBe('exterior photo 4');
    await press('Interior');
    expect(renderer.root.findByType(Image).props.accessibilityLabel).toBe('interior photo 2');
    expect(Image.prefetch).toHaveBeenCalledWith('/medium-3.webp');
  });
  it('handles empty galleries and removal of the currently selected photo', async () => {
    await act(async () => {
      renderer = create(<PhotoViewer media={media} />);
    });
    await press('Next');
    await act(async () => renderer.update(<PhotoViewer media={media.slice(0, 1)} />));
    expect(renderer.root.findByType(Image).props.accessibilityLabel).toBe('exterior photo 1');
    await press('Interior');
    expect(renderer.root.findAllByType(Image)).toHaveLength(0);
    expect(
      renderer.root.findAllByType(Button).find((b) => b.props.children === 'Next')!.props.disabled,
    ).toBe(true);
  });
});
