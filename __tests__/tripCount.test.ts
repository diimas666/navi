import {isCountedTrip, MIN_TRIP_M, tripTotals} from '../src/services/trips/tripCount';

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

test('totals skip 0 m trips and give an average speed', () => {
  const totals = tripTotals([
    {distanceM: 10_000, durationS: 900},
    {distanceM: 0, durationS: 300},
    {distanceM: 5_000, durationS: 900},
  ]);
  expect(totals).toEqual({count: 2, distanceM: 15_000, durationS: 1800, averageKmh: 30});
});

test('no driving time gives no average', () => {
  expect(tripTotals([]).averageKmh).toBeNull();
});
