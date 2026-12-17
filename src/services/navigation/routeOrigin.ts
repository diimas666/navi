import type {Place} from '../../models/domain';
import {haversineMeters} from '../../utils/geo';

type Point = {latitude: number; longitude: number};

/** How close the car must be to a chosen start for that start to count as "already here". */
export const ORIGIN_REACHED_M = 150;

export type RouteOrigin = {
  latitude: number;
  longitude: number;
  /** True when the route starts at a point the driver chose, not at the car. */
  custom: boolean;
};

/**
 * Where a planned route starts.
 * A start point the driver picked by hand always wins. Without one the route
 * starts at the live fix, then at the shown car position, then at the fallback.
 */
export function routeOrigin(
  custom: Point | null,
  here: Point | null,
  shown: Point | null,
  fallback?: Point | null,
): RouteOrigin | null {
  if (custom && isPoint(custom)) {
    return {latitude: custom.latitude, longitude: custom.longitude, custom: true};
  }
  const picked = [here, shown, fallback ?? null].find(point => point != null && isPoint(point));
  if (!picked) {
    return null;
  }
  return {latitude: picked.latitude, longitude: picked.longitude, custom: false};
}

/**
 * Stops for live guidance after the driver leaves the A→B preview.
 * The guidance follows the car, so a start point away from the car becomes the
 * first stop: the car drives to A first and then on to B. A start point the car
 * already stands at is simply dropped.
 */
export function stopsForDeparture(origin: Place | null, stops: Place[], car: Point | null): Place[] {
  if (!origin) {
    return stops;
  }
  if (car && isPoint(car) && haversineMeters(car.latitude, car.longitude, origin.latitude, origin.longitude) <= ORIGIN_REACHED_M) {
    return stops;
  }
  return [origin, ...stops];
}

/** A start point chosen by a tap on the map. */
export function originFromMap(latitude: number, longitude: number, name: string): Place {
  return {
    id: `origin-${longitude.toFixed(5)}-${latitude.toFixed(5)}`,
    name,
    latitude,
    longitude,
    kind: 'origin',
  };
}

function isPoint(point: Point): boolean {
  return Number.isFinite(point.latitude) && Number.isFinite(point.longitude);
}
