import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Image } from 'expo-image';
import { GestureDetector } from 'react-native-gesture-handler';
import type { Media } from '@vehicles-marketplace/validation';
import { PhotoViewer } from './photo-viewer';
import { Button } from './button';

jest.mock('expo-image', () => {
  const { View } = jest.requireActual('react-native');
  return {
    Image: Object.assign((props: object) => <View {...props} />, {
      prefetch: jest.fn().mockResolvedValue(true),
    }),
  };
});
jest.mock('react-native-reanimated', () => {
  const { View } = jest.requireActual('react-native');
  const { useRef } = jest.requireActual('react');
  return {
    __esModule: true,
    default: { View },
    useSharedValue: (value: unknown) =>
      useRef({
        value,
        get() {
          return this.value;
        },
        set(next: unknown) {
          this.value = next;
        },
      }).current,
    useAnimatedStyle: (style: () => object) => style(),
    withTiming: (value: number) => value,
    runOnJS: (callback: (...args: unknown[]) => unknown) => callback,
  };
});
jest.mock('react-native-gesture-handler', () => {
  const builder = () => {
    const handlers: Record<string, unknown> = {};
    const gesture: Record<string, unknown> = { handlers };
    for (const method of [
      'activeOffsetX',
      'failOffsetY',
      'maxPointers',
      'runOnJS',
      'onEnd',
      'onBegin',
      'onStart',
      'onUpdate',
      'onFinalize',
    ])
      gesture[method] = (value: unknown) => {
        handlers[method] = value;
        return gesture;
      };
    return gesture;
  };
  return {
    Gesture: { Pan: builder, Pinch: builder, Simultaneous: (...gestures: unknown[]) => gestures },
    GestureDetector: ({ children }: { children: React.ReactNode }) => children,
  };
});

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
    const pan = renderer.root.findByType(GestureDetector).props.gesture[1];
    expect(pan.handlers.failOffsetY).toEqual([-16, 16]);
    await act(async () => pan.handlers.onEnd({ translationX: -150 }));
    expect(renderer.root.findByType(Image).props.accessibilityLabel).toBe('exterior photo 4');
    await press('Interior');
    expect(renderer.root.findByType(Image).props.accessibilityLabel).toBe('interior photo 2');
    expect(Image.prefetch).toHaveBeenCalledWith(expect.arrayContaining(['/medium-3.webp']), {
      cachePolicy: 'disk',
    });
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
  it('coordinates pinch with the parent and never falls back to an original', async () => {
    const onZoomChange = jest.fn();
    await act(async () => {
      renderer = create(<PhotoViewer media={media} onZoomChange={onZoomChange} />);
    });
    const pinch = renderer.root.findByType(GestureDetector).props.gesture[0];
    await act(async () => pinch.handlers.onStart());
    expect(onZoomChange).toHaveBeenLastCalledWith(true);
    await act(async () => pinch.handlers.onFinalize());
    expect(onZoomChange).toHaveBeenLastCalledWith(false);
    const pan = renderer.root.findByType(GestureDetector).props.gesture[1];
    await act(async () => pan.handlers.onEnd({ translationX: -150 }));
    expect(renderer.root.findByType(Image).props.accessibilityLabel).toBe('exterior photo 1');
    await act(async () =>
      renderer.update(
        <PhotoViewer media={[{ ...media[0]!, mediumUrl: null, thumbnailUrl: null }]} />,
      ),
    );
    expect(renderer.root.findAllByType(Image)).toHaveLength(0);
  });
});
