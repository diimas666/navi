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
jest.mock('../src/services/trips/tripPlace', () => ({
  ...jest.requireActual('../src/services/trips/tripPlace'),
  reversePlace: async () => '',
}));
jest.mock('../src/components/TripCard', () => {
  const {Text} = require('react-native');
  return {TripCard: ({trip}: {trip: {id: string}}) => <Text>{`card-${trip.id}`}</Text>};
});

import {TripsScreen} from '../src/screens/TripsScreen';
import {useSettingsStore} from '../src/store/settingsStore';
import {useTripStore} from '../src/store/tripStore';

function flatText(node: ReactTestInstance | string): string {
  if (typeof node === 'string') {
    return node;
  }
  return node.children.map(child => flatText(child as ReactTestInstance | string)).join('');
}

const now = Date.now();
const trip = (id: string, distanceM: number, durationS: number) => ({
  id,
  startedAt: now - 3_600_000,
  endedAt: now - 3_600_000 + durationS * 1000,
  distanceM,
  durationS,
  gpsDistanceM: distanceM,
  drDistanceM: 0,
  maxSpeedMps: 20,
  track: [],
});

test('0 m trips are hidden and the totals count only real drives', async () => {
  useSettingsStore.setState({language: 'ru'});
  useTripStore.setState({trips: [trip('a', 12_000, 900), trip('zero', 0, 120), trip('b', 6_000, 900)]} as any);
  let screen!: ReactTestRenderer;
  await act(async () => {
    screen = create(<TripsScreen navigation={{navigate: jest.fn()} as any} route={{} as any} />);
  });
  const all = flatText(screen.root);
  expect(all).toContain('card-a');
  expect(all).toContain('card-b');
  expect(all).not.toContain('card-zero');
  expect(all).toContain('Поездок');
  expect(all).toContain('18.0 км');
  expect(all).toContain('36 км/ч');
  await act(async () => screen.unmount());
});

test('the filter menu opens inside the header block, under the title', async () => {
  useSettingsStore.setState({language: 'ru'});
  useTripStore.setState({trips: [trip('a', 12_000, 900)]} as any);
  let screen!: ReactTestRenderer;
  await act(async () => {
    screen = create(<TripsScreen navigation={{navigate: jest.fn()} as any} route={{} as any} />);
  });
  const filter = screen.root.findAll(node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel)
    .find(node => flatText(node) === '' && node.props.accessibilityRole === 'button' && node.props.accessibilityLabel !== 'Отмена');
  await act(async () => filter!.props.onPress());
  const week = screen.root.findAll(node => typeof node.props.onPress === 'function' && flatText(node) === 'Неделя')[0];
  // The menu and the title share one parent block, so the menu sits right under the header.
  let parent: ReactTestInstance | null = week;
  let block: ReactTestInstance | null = null;
  while (parent) {
    if (flatText(parent).includes('Поездки') && flatText(parent).includes('Неделя')) {
      block = parent;
      break;
    }
    parent = parent.parent;
  }
  expect(block).not.toBeNull();
  expect(flatText(block!)).not.toContain('card-a');
  await act(async () => week.props.onPress());
  // The menu closes and the summary now says which period it counts.
  expect(flatText(screen.root)).not.toContain('Месяц');
  expect(flatText(screen.root)).toContain('Неделя1Поездок');
  await act(async () => screen.unmount());
});
