import {act, create, type ReactTestInstance, type ReactTestRenderer} from 'react-test-renderer';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: async () => null,
  setItem: async () => undefined,
  removeItem: async () => undefined,
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0}),
  SafeAreaView: ({children}: {children: unknown}) => children,
}));

import {SettingsScreen} from '../src/screens/SettingsScreen';
import {useSettingsStore} from '../src/store/settingsStore';

function flatText(node: ReactTestInstance | string): string {
  if (typeof node === 'string') {
    return node;
  }
  return node.children.map(child => flatText(child as ReactTestInstance | string)).join('');
}

function tap(screen: ReactTestRenderer, text: string) {
  const node = screen.root.findAll(item => typeof item.props.onPress === 'function' && flatText(item) === text)[0];
  if (!node) {
    throw new Error(`No "${text}"`);
  }
  return act(async () => node.props.onPress());
}

test('language and route choice are one tap, no menu', async () => {
  useSettingsStore.setState({language: 'uk', routePref: 'shorter', voice: true});
  let screen!: ReactTestRenderer;
  await act(async () => {
    screen = create(<SettingsScreen navigation={{navigate: jest.fn()} as any} route={{} as any} />);
  });
  expect(flatText(screen.root)).toContain('Маршрут');

  await tap(screen, 'Русский');
  expect(useSettingsStore.getState().language).toBe('ru');
  // The screen switched language at once.
  expect(flatText(screen.root)).toContain('Быстрее');

  await tap(screen, 'Без трасс');
  expect(useSettingsStore.getState().routePref).toBe('noHighway');

  const label = screen.root.findAll(item => (item.type as unknown) === 'Text' && flatText(item) === 'Голосовые подсказки')[0];
  let row: ReactTestInstance | null = label.parent;
  while (row && row.findAll(item => typeof item.props.onValueChange === 'function').length === 0) {
    row = row.parent;
  }
  const voice = row!.findAll(item => typeof item.props.onValueChange === 'function')[0];
  await act(async () => voice.props.onValueChange(false));
  expect(useSettingsStore.getState().voice).toBe(false);

  await act(async () => screen.unmount());
});
