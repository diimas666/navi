import {
  ORIGIN_REACHED_M,
  originFromMap,
  routeOrigin,
  stopsForDeparture,
} from '../src/services/navigation/routeOrigin';
import type {Place} from '../src/models/domain';

const pointA: Place = {id: 'a', name: 'Точка А', latitude: 46.47, longitude: 30.73, kind: 'origin'};
const cafe: Place = {id: 'cafe', name: 'Кафе', latitude: 46.49, longitude: 30.74, kind: 'cafe'};

test('without a picked point the route starts at the live fix, as before', () => {
  const start = routeOrigin(null, {latitude: 46.48, longitude: 30.72}, {latitude: 46.1, longitude: 30.1});
  expect(start).toEqual({latitude: 46.48, longitude: 30.72, custom: false});
});

test('without a live fix the shown car position is used, then the fallback', () => {
  expect(routeOrigin(null, null, {latitude: 46.1, longitude: 30.1})).toEqual({
    latitude: 46.1,
    longitude: 30.1,
    custom: false,
  });
  expect(routeOrigin(null, null, null, {latitude: 50.45, longitude: 30.52})).toEqual({
    latitude: 50.45,
    longitude: 30.52,
    custom: false,
  });
});

test('a picked point A wins over GPS', () => {
  const start = routeOrigin(pointA, {latitude: 46.48, longitude: 30.72}, {latitude: 46.1, longitude: 30.1});
  expect(start).toEqual({latitude: 46.47, longitude: 30.73, custom: true});
});

test('a picked point A works with no GPS at all', () => {
  expect(routeOrigin(pointA, null, null)).toEqual({latitude: 46.47, longitude: 30.73, custom: true});
});

test('no point anywhere gives no start', () => {
  expect(routeOrigin(null, null, null)).toBeNull();
});

test('a broken picked point is ignored', () => {
  const broken = {latitude: Number.NaN, longitude: 30.7};
  expect(routeOrigin(broken, {latitude: 46.48, longitude: 30.72}, null)).toEqual({
    latitude: 46.48,
    longitude: 30.72,
    custom: false,
  });
});

test('on departure a far point A becomes the first stop', () => {
  const stops = stopsForDeparture(pointA, [cafe], {latitude: 46.6, longitude: 30.9});
  expect(stops.map(stop => stop.id)).toEqual(['a', 'cafe']);
});

test('on departure point A is dropped when the car already stands there', () => {
  const nearby = {latitude: pointA.latitude + (ORIGIN_REACHED_M / 2) / 111_000, longitude: pointA.longitude};
  expect(stopsForDeparture(pointA, [cafe], nearby)).toEqual([cafe]);
});

test('on departure with an unknown car position point A is kept', () => {
  expect(stopsForDeparture(pointA, [], null)).toEqual([pointA]);
});

test('without point A the stops do not change', () => {
  const stops = [cafe];
  expect(stopsForDeparture(null, stops, {latitude: 46.6, longitude: 30.9})).toBe(stops);
});

test('a map tap gives a stable start place', () => {
  expect(originFromMap(46.4825, 30.7233, 'Точка А')).toEqual({
    id: 'origin-30.72330-46.48250',
    name: 'Точка А',
    latitude: 46.4825,
    longitude: 30.7233,
    kind: 'origin',
  });
});
