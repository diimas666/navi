/**
 * Taps through the A→B flow on the map screen: open "From", put point A on the map,
 * see the route start at A, go back to "my location", then leave for the road.
 */
import {act, create, type ReactTestInstance, type ReactTestRenderer} from 'react-test-renderer';
import type {RoutePlan} from '../src/models/domain';

const mockGetLatestFix = jest.fn();
const mockStreetRoutes = jest.fn();
const mockMapProps: {current: Record<string, any>} = {current: {}};

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: async () => null,
  setItem: async () => undefined,
  removeItem: async () => undefined,
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0}),
  SafeAreaView: ({children}: {children: unknown}) => children,
}));
jest.mock('react-native-reanimated', () => {
  const {View} = require('react-native');
  const fade = {duration: () => fade};
  return {__esModule: true, default: {View}, FadeInDown: fade};
});
jest.mock('../src/native/NativeLocationManager', () => ({
  __esModule: true,
  default: {
    getLatestFix: (...args: unknown[]) => mockGetLatestFix(...args),
    requestWhenInUse: async () => 'authorizedWhenInUse',
  },
}));
jest.mock('../src/native/NativeTripSession', () => ({
  __esModule: true,
  default: {startNavigation: async () => true, stopNavigation: () => undefined, stopSpeaking: () => undefined},
}));
jest.mock('../src/native/NativeMapStore', () => null);
jest.mock('../src/services/roads/StreetRouter', () => ({
  streetRoutes: (...args: unknown[]) => mockStreetRoutes(...args),
}));
jest.mock('../src/services/maps/regionData', () => ({loadCorridor: async () => undefined}));
jest.mock('../src/services/navigation/joinPlans', () => ({planThroughStops: () => []}));
jest.mock('../src/services/maps/houses', () => ({
  snapPlaceToHouse: (place: unknown) => place,
  searchHousesOnStreet: () => [],
}));
jest.mock('../src/services/maps/regionCoverage', () => ({
  ...jest.requireActual('../src/services/maps/regionCoverage'),
  missingRegionsAlong: () => [],
  coverageGapAhead: () => false,
}));
jest.mock('../src/services/navigation/speakCue', () => ({
  speakManeuver: () => undefined,
  stopManeuverSpeech: () => undefined,
}));
jest.mock('../src/services/navigation/dictate', () => ({dictate: async () => '', stopDictation: () => undefined}));
jest.mock('../src/hooks/useAppServices', () => ({
  placeHere: () => undefined,
  releaseHere: () => undefined,
  saveOpenTrip: () => undefined,
}));
jest.mock('../src/services/maps/Geocoder', () => ({
  ...jest.requireActual('../src/services/maps/Geocoder'),
  googleSearchOn: () => false,
  suggestPlacesNow: (query: string) =>
    query.startsWith('Вокз')
      ? [{id: 'station', name: 'Вокзал', latitude: 46.47, longitude: 30.74, kind: 'train'}]
      : [],
  suggestPlaces: async (query: string) =>
    query.startsWith('Вокз')
      ? [{id: 'station', name: 'Вокзал', latitude: 46.47, longitude: 30.74, kind: 'train'}]
      : [],
}));
jest.mock('../src/navigation/navigationRef', () => ({openAdapterSetup: () => undefined}));
jest.mock('../src/components/NaviMap', () => ({
  NaviMap: (props: Record<string, unknown>) => {
    mockMapProps.current = props;
    return null;
  },
}));
jest.mock('../src/components/HotPlaces', () => ({HotPlaces: () => null}));
jest.mock('../src/components/MapControls', () => ({MapControls: () => null}));
jest.mock('../src/components/AlongSheet', () => ({AlongSheet: () => null}));
jest.mock('../src/components/MapCoach', () => ({MapCoach: () => null}));
jest.mock('../src/components/ManeuverBanner', () => ({ManeuverBanner: () => null}));
jest.mock('../src/components/TripReadout', () => ({TripReadout: () => null}));
jest.mock('../src/components/RouteNeedBanner', () => ({RouteNeedBanner: () => null}));
jest.mock('../src/components/JamPill', () => ({JamPill: () => null}));
jest.mock('../src/components/SystemStatus', () => ({StatusIcons: () => null, offRoadEta: () => null}));

import {MapScreen} from '../src/screens/MapScreen';
import {useSessionStore} from '../src/store/sessionStore';
import {useSettingsStore} from '../src/store/settingsStore';
import {usePlacesStore} from '../src/store/placesStore';

function lineFrom(lat: number, lon: number, toLat: number, toLon: number): RoutePlan {
  const coordinates: Array<[number, number]> = [];
  for (let index = 0; index <= 20; index += 1) {
    coordinates.push([lon + ((toLon - lon) * index) / 20, lat + ((toLat - lat) * index) / 20]);
  }
  return {distanceM: 4200, durationS: 420, steps: [], coordinates, via: 'street'};
}

const CAR = {latitude: 46.48, longitude: 30.72};
const POINT_A = {latitude: 46.5, longitude: 30.7};
const POINT_B = {latitude: 46.44, longitude: 30.75};

function texts(root: ReactTestRenderer): string {
  return root.root
    .findAll(node => (node.type as unknown) === 'Text')
    .map(node => flatText(node))
    .join(' | ');
}

function flatText(node: ReactTestInstance | string): string {
  if (typeof node === 'string') {
    return node;
  }
  return node.children.map(child => flatText(child as ReactTestInstance | string)).join('');
}

function button(root: ReactTestRenderer, label: string): ReactTestInstance {
  const found = root.root.findAll(
    node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function',
  );
  if (found.length === 0) {
    throw new Error(`No button "${label}"`);
  }
  return found[0];
}

function buttonWithText(root: ReactTestRenderer, text: string): ReactTestInstance {
  const found = root.root.findAll(
    node =>
      node.props.accessibilityRole === 'button' &&
      typeof node.props.onPress === 'function' &&
      flatText(node).includes(text),
  );
  if (found.length === 0) {
    throw new Error(`No button with "${text}"`);
  }
  return found[found.length - 1];
}

async function settle() {
  for (let round = 0; round < 6; round += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

const navigation = {navigate: jest.fn()} as any;

beforeEach(() => {
  jest.useFakeTimers();
  mockGetLatestFix.mockReset();
  mockGetLatestFix.mockResolvedValue({...CAR, horizontalAccuracy: 8, timestamp: Date.now()});
  mockStreetRoutes.mockReset();
  mockStreetRoutes.mockImplementation(async (lat: number, lon: number, toLat: number, toLon: number, _h: unknown, stops: Array<{latitude: number; longitude: number}> = []) => {
    const route = lineFrom(lat, lon, toLat, toLon);
    if (stops.length > 0) {
      route.coordinates.splice(1, 0, [stops[0].longitude, stops[0].latitude]);
    }
    return [route];
  });
  useSettingsStore.setState({language: 'ru', mapCoach: false});
  usePlacesStore.setState({places: {}, extra: []});
  useSessionStore.setState({
    origin: null,
    route: null,
    stops: [],
    driving: false,
    displayLatitude: CAR.latitude,
    displayLongitude: CAR.longitude,
    manualHere: false,
  });
});

afterEach(() => {
  jest.useRealTimers();
});

test('point A on the map, route from A to B, then back to my location', async () => {
  let screen!: ReactTestRenderer;
  await act(async () => {
    screen = create(<MapScreen navigation={navigation} route={{} as any} />);
  });
  await settle();

  // By default the start is the driver's own location.
  expect(texts(screen)).toContain('Откуда: Моё местоположение');

  // Tap "From" and then the map-pin button of the origin field.
  await act(async () => button(screen, 'Откуда едем?').props.onPress());
  await act(async () => button(screen, 'Выбрать точку А на карте').props.onPress());
  expect(texts(screen)).toContain('Коснитесь карты, чтобы поставить точку А');

  // Tap the map: point A lands there.
  await act(async () => mockMapProps.current.onMapPress(POINT_A.longitude, POINT_A.latitude));
  await settle();
  expect(useSessionStore.getState().origin).toMatchObject({...POINT_A, name: 'Точка А'});
  expect(mockMapProps.current.origin).toMatchObject(POINT_A);

  // Now the destination pin, tap the map for B.
  await act(async () => button(screen, 'Выбрать точку на карте').props.onPress());
  await act(async () => mockMapProps.current.onMapPress(POINT_B.longitude, POINT_B.latitude));
  await settle();

  const fromA = useSessionStore.getState().route;
  expect(fromA?.coordinates[0]).toEqual([POINT_A.longitude, POINT_A.latitude]);
  expect(mockGetLatestFix).not.toHaveBeenCalled();
  expect(texts(screen)).toContain('Маршрут от точки А. В путь: сначала поведу к А');

  // A route from point A never starts by itself.
  await act(async () => {
    jest.advanceTimersByTime(12_000);
  });
  await settle();
  expect(useSessionStore.getState().driving).toBe(false);

  // "×" puts the start back on GPS and the route is rebuilt from the car.
  await act(async () => button(screen, 'Старт с моей геопозиции').props.onPress());
  await settle();
  expect(useSessionStore.getState().origin).toBeNull();
  expect(useSessionStore.getState().route?.coordinates[0]).toEqual([CAR.longitude, CAR.latitude]);
  expect(texts(screen)).toContain('Откуда: Моё местоположение');
  expect(texts(screen)).not.toContain('сначала поведу к А');

  // After × the trip still waits for «Поехали»: no countdown starts a drive the driver did not ask for.
  await act(async () => {
    jest.advanceTimersByTime(12_000);
  });
  await settle();
  expect(useSessionStore.getState().driving).toBe(false);

  await act(async () => screen.unmount());
});

test('leaving from a route A→B leads the car through A first', async () => {
  let screen!: ReactTestRenderer;
  await act(async () => {
    screen = create(<MapScreen navigation={navigation} route={{} as any} />);
  });
  await settle();

  await act(async () => button(screen, 'Откуда едем?').props.onPress());
  await act(async () => button(screen, 'Выбрать точку А на карте').props.onPress());
  await act(async () => mockMapProps.current.onMapPress(POINT_A.longitude, POINT_A.latitude));
  await settle();
  await act(async () => button(screen, 'Выбрать точку на карте').props.onPress());
  await act(async () => mockMapProps.current.onMapPress(POINT_B.longitude, POINT_B.latitude));
  await settle();

  await act(async () => buttonWithText(screen, 'Поехали').props.onPress());
  await settle();

  const session = useSessionStore.getState();
  expect(session.driving).toBe(true);
  expect(session.origin).toBeNull();
  expect(session.stops).toHaveLength(1);
  expect(session.stops[0]).toMatchObject(POINT_A);
  // Live guidance starts at the car and passes A.
  expect(session.route?.coordinates[0]).toEqual([CAR.longitude, CAR.latitude]);
  expect(session.route?.coordinates[1]).toEqual([POINT_A.longitude, POINT_A.latitude]);
  expect(mockMapProps.current.origin).toBeNull();

  await act(async () => screen.unmount());
});

test('without point A the old flow is unchanged: the route starts at the car and leaves by itself', async () => {
  let screen!: ReactTestRenderer;
  await act(async () => {
    screen = create(<MapScreen navigation={navigation} route={{} as any} />);
  });
  await settle();

  await act(async () => button(screen, 'Выбрать точку на карте').props.onPress());
  await act(async () => mockMapProps.current.onMapPress(POINT_B.longitude, POINT_B.latitude));
  await settle();
  expect(useSessionStore.getState().route?.coordinates[0]).toEqual([CAR.longitude, CAR.latitude]);
  expect(texts(screen)).toContain('Откуда: Моё местоположение');

  await act(async () => {
    jest.advanceTimersByTime(12_000);
  });
  await settle();
  expect(useSessionStore.getState().driving).toBe(true);

  await act(async () => screen.unmount());
});

test('point A can also be found by search', async () => {
  let screen!: ReactTestRenderer;
  await act(async () => {
    screen = create(<MapScreen navigation={navigation} route={{} as any} />);
  });
  await settle();

  await act(async () => button(screen, 'Выбрать точку на карте').props.onPress());
  await act(async () => mockMapProps.current.onMapPress(POINT_B.longitude, POINT_B.latitude));
  await settle();

  await act(async () => button(screen, 'Откуда едем?').props.onPress());
  // The origin field opens its own search sheet.
  await act(async () => button(screen, 'Откуда едем?').props.onPress());
  const input = screen.root.findAll(
    node => node.props.placeholder === 'Откуда едем?' && typeof node.props.onChangeText === 'function',
  )[0];
  await act(async () => input.props.onChangeText('Вокзал'));
  await act(async () => {
    jest.advanceTimersByTime(50);
  });
  await settle();
  const row = screen.root.findAll(
    node => node.props.accessibilityRole === 'button' && typeof node.props.onPressIn === 'function' && flatText(node).includes('Вокзал'),
  )[0];
  await act(async () => row.props.onPressIn());
  await settle();

  expect(useSessionStore.getState().origin).toMatchObject({id: 'station', name: 'Вокзал'});
  expect(useSessionStore.getState().route?.coordinates[0]).toEqual([30.74, 46.47]);
  expect(texts(screen)).toContain('Вокзал');

  await act(async () => screen.unmount());
});

test('× closes an empty origin field and leaves "Where to?" as it was', async () => {
  let screen!: ReactTestRenderer;
  await act(async () => {
    screen = create(<MapScreen navigation={navigation} route={{} as any} />);
  });
  await settle();

  // Pick B first: the route goes from the car.
  await act(async () => button(screen, 'Выбрать точку на карте').props.onPress());
  await act(async () => mockMapProps.current.onMapPress(POINT_B.longitude, POINT_B.latitude));
  await settle();
  const before = useSessionStore.getState().route;
  expect(before?.coordinates[0]).toEqual([CAR.longitude, CAR.latitude]);
  const calls = mockStreetRoutes.mock.calls.length;

  // Open the origin field, change one's mind, press ×.
  await act(async () => button(screen, 'Откуда едем?').props.onPress());
  expect(texts(screen)).not.toContain('Откуда: Моё местоположение');
  await act(async () => button(screen, 'Старт с моей геопозиции').props.onPress());
  await settle();

  // The field is closed, the chip is back, the route to B is untouched and not rebuilt.
  expect(texts(screen)).toContain('Откуда: Моё местоположение');
  expect(useSessionStore.getState().origin).toBeNull();
  expect(useSessionStore.getState().route).toBe(before);
  expect(mockStreetRoutes.mock.calls.length).toBe(calls);

  await act(async () => screen.unmount());
});

test('× while picking A on the map stops the picking and closes the field', async () => {
  let screen!: ReactTestRenderer;
  await act(async () => {
    screen = create(<MapScreen navigation={navigation} route={{} as any} />);
  });
  await settle();

  await act(async () => button(screen, 'Откуда едем?').props.onPress());
  await act(async () => button(screen, 'Выбрать точку А на карте').props.onPress());
  expect(texts(screen)).toContain('Коснитесь карты, чтобы поставить точку А');
  await act(async () => button(screen, 'Старт с моей геопозиции').props.onPress());
  await settle();

  expect(texts(screen)).not.toContain('Коснитесь карты, чтобы поставить точку А');
  expect(texts(screen)).toContain('Откуда: Моё местоположение');
  // A tap on the map no longer sets point A.
  expect(mockMapProps.current.onMapPress).toBeUndefined();

  await act(async () => screen.unmount());
});

test('⇅ swaps the car and B, and swapping back returns to the live position', async () => {
  let screen!: ReactTestRenderer;
  await act(async () => {
    screen = create(<MapScreen navigation={navigation} route={{} as any} />);
  });
  await settle();

  await act(async () => button(screen, 'Выбрать точку на карте').props.onPress());
  await act(async () => mockMapProps.current.onMapPress(POINT_B.longitude, POINT_B.latitude));
  await settle();

  await act(async () => button(screen, 'Поменять А и Б местами').props.onPress());
  await settle();
  // B is now the start, "my location" is the destination.
  expect(useSessionStore.getState().origin).toMatchObject({...POINT_B, name: 'Точка А'});
  const there = useSessionStore.getState().route;
  expect(there?.coordinates[0]).toEqual([POINT_B.longitude, POINT_B.latitude]);
  expect(there?.coordinates[there.coordinates.length - 1]).toEqual([CAR.longitude, CAR.latitude]);
  expect(useSessionStore.getState().destinationName).toBe('Моё местоположение');

  await act(async () => button(screen, 'Поменять А и Б местами').props.onPress());
  await settle();
  // Back: the start is the live position again, not a frozen point.
  expect(useSessionStore.getState().origin).toBeNull();
  expect(useSessionStore.getState().route?.coordinates[0]).toEqual([CAR.longitude, CAR.latitude]);
  expect(useSessionStore.getState().destinationLatitude).toBe(POINT_B.latitude);
  expect(texts(screen)).toContain('Откуда: Моё местоположение');

  await act(async () => screen.unmount());
});

test('home from saved places becomes point A with one tap', async () => {
  usePlacesStore.setState({
    places: {home: {kind: 'home', name: 'вул. Садова, 5', latitude: 46.51, longitude: 30.69}},
    extra: [],
  });
  let screen!: ReactTestRenderer;
  await act(async () => {
    screen = create(<MapScreen navigation={navigation} route={{} as any} />);
  });
  await settle();

  await act(async () => button(screen, 'Откуда едем?').props.onPress());
  const home = buttonWithText(screen, 'Дом');
  await act(async () => home.props.onPress());
  await settle();

  expect(useSessionStore.getState().origin).toMatchObject({latitude: 46.51, longitude: 30.69, name: 'Дом'});
  expect(mockMapProps.current.origin).toMatchObject({latitude: 46.51, longitude: 30.69});

  await act(async () => screen.unmount());
});
