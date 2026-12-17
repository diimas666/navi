import {isCountedTrip, MIN_TRIP_M} from '../src/services/trips/tripCount';

test('a 0 m trip is not counted', () => {
  expect(isCountedTrip({distanceM: 0})).toBe(false);
});

test('GPS jitter while standing still is not counted', () => {
  expect(isCountedTrip({distanceM: MIN_TRIP_M - 1})).toBe(false);
});

test('a real drive is counted', () => {
  expect(isCountedTrip({distanceM: MIN_TRIP_M})).toBe(true);
  expect(isCountedTrip({distanceM: 4200})).toBe(true);
});

test('a broken distance is not counted', () => {
  expect(isCountedTrip({distanceM: Number.NaN})).toBe(false);
});
