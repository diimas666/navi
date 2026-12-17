import type {RoutePlan} from '../src/models/domain';

const mockGetLatestFix = jest.fn();
const mockStreetRoutes = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({getItem: async () => null, setItem: async () => undefined}));
jest.mock('../src/native/NativeLocationManager', () => ({
  __esModule: true,
  default: {
    getLatestFix: (...args: unknown[]) => mockGetLatestFix(...args),
    requestWhenInUse: async () => 'authorizedWhenInUse',
  },
}));
jest.mock('../src/native/NativeTripSession', () => ({__esModule: true, default: null}));
jest.mock('../src/native/NativeMapStore', () => null);
jest.mock('../src/services/roads/StreetRouter', () => ({
  streetRoutes: (...args: unknown[]) => mockStreetRoutes(...args),
}));
jest.mock('../src/services/maps/regionData', () => ({loadCorridor: async () => undefined}));
jest.mock('../src/services/navigation/joinPlans', () => ({planThroughStops: () => []}));
jest.mock('../src/services/maps/houses', () => ({snapPlaceToHouse: (place: unknown) => place}));

import {startTripTo} from '../src/services/navigation/startTrip';
import {useSessionStore} from '../src/store/sessionStore';

function lineFrom(lat: number, lon: number, toLat: number, toLon: number): RoutePlan {
  const coordinates: Array<[number, number]> = [];
  for (let index = 0; index <= 20; index += 1) {
    coordinates.push([lon + ((toLon - lon) * index) / 20, lat + ((toLat - lat) * index) / 20]);
  }
  return {distanceM: 4200, durationS: 420, steps: [], coordinates, via: 'street'};
}

const destination = {id: 'b', name: 'Точка Б', latitude: 46.44, longitude: 30.75, kind: 'place'};

beforeEach(() => {
  mockGetLatestFix.mockReset();
  mockStreetRoutes.mockReset();
  mockStreetRoutes.mockImplementation(async (originLat: number, originLon: number, toLat: number, toLon: number) => [
    lineFrom(originLat, originLon, toLat, toLon),
  ]);
  useSessionStore.setState({
    origin: null,
    displayLatitude: null,
    displayLongitude: null,
    manualHere: false,
    stops: [],
    route: null,
  });
});

test('the route starts at the phone position when no point A is picked', async () => {
  mockGetLatestFix.mockResolvedValue({
    latitude: 46.48,
    longitude: 30.72,
    horizontalAccuracy: 10,
    timestamp: Date.now(),
  });
  await expect(startTripTo(destination)).resolves.toBe('ok');
  expect(mockStreetRoutes.mock.calls[0].slice(0, 4)).toEqual([46.48, 30.72, 46.44, 30.75]);
  expect(useSessionStore.getState().route?.coordinates[0]).toEqual([30.72, 46.48]);
});

test('the route starts at point A and does not ask for GPS', async () => {
  useSessionStore.setState({
    origin: {id: 'a', name: 'Точка А', latitude: 46.5, longitude: 30.7, kind: 'origin'},
    displayLatitude: 46.48,
    displayLongitude: 30.72,
  });
  await expect(startTripTo(destination)).resolves.toBe('ok');
  expect(mockGetLatestFix).not.toHaveBeenCalled();
  expect(mockStreetRoutes.mock.calls[0].slice(0, 5)).toEqual([46.5, 30.7, 46.44, 30.75, null]);
  expect(useSessionStore.getState().route?.coordinates[0]).toEqual([30.7, 46.5]);
  // The car marker stays where the car is.
  expect(useSessionStore.getState().displayLatitude).toBe(46.48);
  expect(useSessionStore.getState().displayLongitude).toBe(30.72);
});

test('a route from point A is built with no GPS fix at all', async () => {
  mockGetLatestFix.mockResolvedValue(null);
  useSessionStore.setState({
    origin: {id: 'a', name: 'Точка А', latitude: 46.5, longitude: 30.7, kind: 'origin'},
  });
  await expect(startTripTo(destination)).resolves.toBe('ok');
  expect(useSessionStore.getState().destinationName).toBe('Точка Б');
});

test('a route that finishes after point A changed is dropped', async () => {
  const first = {id: 'a1', name: 'A1', latitude: 46.5, longitude: 30.7, kind: 'origin'};
  const second = {id: 'a2', name: 'A2', latitude: 46.52, longitude: 30.68, kind: 'origin'};
  useSessionStore.setState({origin: first});
  mockStreetRoutes.mockImplementationOnce(async (originLat: number, originLon: number, toLat: number, toLon: number) => {
    useSessionStore.setState({origin: second});
    return [lineFrom(originLat, originLon, toLat, toLon)];
  });
  await expect(startTripTo(destination)).resolves.toBe('failed');
  expect(useSessionStore.getState().route).toBeNull();
});

test('clearing point A puts the start back on GPS', async () => {
  mockGetLatestFix.mockResolvedValue({
    latitude: 46.48,
    longitude: 30.72,
    horizontalAccuracy: 10,
    timestamp: Date.now(),
  });
  useSessionStore.getState().setOrigin({id: 'a', name: 'Точка А', latitude: 46.5, longitude: 30.7, kind: 'origin'});
  useSessionStore.getState().setOrigin(null);
  await expect(startTripTo(destination)).resolves.toBe('ok');
  expect(mockGetLatestFix).toHaveBeenCalled();
  expect(useSessionStore.getState().route?.coordinates[0]).toEqual([30.72, 46.48]);
});
