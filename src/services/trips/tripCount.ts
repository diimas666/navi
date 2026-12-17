/** A "trip" shorter than this is the phone standing still or GPS jitter, not a drive. */
export const MIN_TRIP_M = 50;

/** Whether a trip is real enough to keep and to show in the trip list. */
export function isCountedTrip(trip: {distanceM: number}): boolean {
  return Number.isFinite(trip.distanceM) && trip.distanceM >= MIN_TRIP_M;
}

export type TripTotals = {
  count: number;
  distanceM: number;
  durationS: number;
  /** Average speed over the whole period, km/h. Null when there is no driving time. */
  averageKmh: number | null;
};

/** Sums for the trip list header: how many trips, how far, how long, how fast on average. */
export function tripTotals(trips: Array<{distanceM: number; durationS: number}>): TripTotals {
  let distanceM = 0;
  let durationS = 0;
  let count = 0;
  trips.forEach(trip => {
    if (!isCountedTrip(trip)) {
      return;
    }
    count += 1;
    distanceM += trip.distanceM;
    durationS += Number.isFinite(trip.durationS) && trip.durationS > 0 ? trip.durationS : 0;
  });
  const averageKmh = durationS >= 60 ? Math.round((distanceM / durationS) * 3.6) : null;
  return {count, distanceM, durationS, averageKmh};
}
