/** A "trip" shorter than this is the phone standing still or GPS jitter, not a drive. */
export const MIN_TRIP_M = 50;

/** Whether a trip is real enough to keep and to show in the trip list. */
export function isCountedTrip(trip: {distanceM: number}): boolean {
  return Number.isFinite(trip.distanceM) && trip.distanceM >= MIN_TRIP_M;
}
