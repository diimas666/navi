import {haversineMeters} from '../../utils/geo';

/**
 * During jamming the car usually stays on the planned route. The estimate then moves along the
 * route line by the distance dead reckoning covered, so gyro heading drift cannot pull it off the
 * road. The car counts as off the route only when the free estimate really turns away from the
 * line: a gap alone is gyro drift, which used to walk the arrow into yards beside the route.
 */
export type RouteDrState = {
  alongM: number;
  lastLatitude: number;
  lastLongitude: number;
  left: boolean;
  /** Metres the free estimate moved across the route direction. Slow drift never adds up. */
  offM?: number;
};

type Point = {latitude: number; longitude: number};

const MIN_LEAVE_M = 80;
/** A step this far from the route direction is a turn, not drift. */
const TURN_DEG = 40;
const ALIGNED_DEG = 25;
/** Turned movement needed before the car counts as off the route. */
const LEAVE_TURN_M = 40;

export function startRouteDr(alongM: number, estimate: Point): RouteDrState {
  return {alongM, lastLatitude: estimate.latitude, lastLongitude: estimate.longitude, left: false};
}

/**
 * A Wi-Fi or cell fix moved the free estimate. Its projection onto the route becomes the new
 * progress. A step back smaller than the uncertainty is noise and keeps the old progress.
 */
export function pullRouteDr(state: RouteDrState, projectedM: number, estimate: Point, accuracyM: number): RouteDrState {
  const back = state.alongM - projectedM;
  const alongM = back > 0 && back < accuracyM ? state.alongM : projectedM;
  return {alongM, lastLatitude: estimate.latitude, lastLongitude: estimate.longitude, left: false, offM: 0};
}

export function stepRouteDr(
  state: RouteDrState,
  coordinates: Array<[number, number]>,
  estimate: Point,
  accuracyM: number,
): {state: RouteDrState; point: Point | null} {
  const stepM = haversineMeters(state.lastLatitude, state.lastLongitude, estimate.latitude, estimate.longitude);
  let offM = state.offM ?? 0;
  if (coordinates.length >= 2 && stepM > 0.5) {
    const ahead = pointAlong(coordinates, state.alongM);
    const further = pointAlong(coordinates, state.alongM + 15);
    if (haversineMeters(ahead.latitude, ahead.longitude, further.latitude, further.longitude) > 1) {
      const routeCourse = bearing(ahead, further);
      const stepCourse = bearing({latitude: state.lastLatitude, longitude: state.lastLongitude}, estimate);
      const turn = Math.abs(((stepCourse - routeCourse + 540) % 360) - 180);
      if (turn > TURN_DEG) {
        offM += stepM;
      } else if (turn < ALIGNED_DEG) {
        offM = Math.max(0, offM - stepM);
      }
    }
  }
  const next: RouteDrState = {
    alongM: state.alongM + stepM,
    lastLatitude: estimate.latitude,
    lastLongitude: estimate.longitude,
    left: state.left,
    offM,
  };
  if (coordinates.length < 2) {
    return {state: next, point: null};
  }
  const point = pointAlong(coordinates, next.alongM);
  const gap = haversineMeters(point.latitude, point.longitude, estimate.latitude, estimate.longitude);
  const tolerance = Math.max(MIN_LEAVE_M, accuracyM * 1.5);
  if (gap > tolerance && offM >= LEAVE_TURN_M) {
    return {state: {...next, left: true}, point: null};
  }
  return {state: {...next, left: false}, point};
}

function bearing(from: Point, to: Point): number {
  const p1 = (from.latitude * Math.PI) / 180;
  const p2 = (to.latitude * Math.PI) / 180;
  const dLon = ((to.longitude - from.longitude) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function pointAlong(coordinates: Array<[number, number]>, alongM: number): Point {
  let walked = 0;
  for (let index = 1; index < coordinates.length; index += 1) {
    const [lonA, latA] = coordinates[index - 1];
    const [lonB, latB] = coordinates[index];
    const segment = haversineMeters(latA, lonA, latB, lonB);
    if (walked + segment >= alongM && segment > 0) {
      const t = Math.max(0, (alongM - walked) / segment);
      return {latitude: latA + (latB - latA) * t, longitude: lonA + (lonB - lonA) * t};
    }
    walked += segment;
  }
  const [lon, lat] = coordinates[coordinates.length - 1] ?? [0, 0];
  return {latitude: lat, longitude: lon};
}
