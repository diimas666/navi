import {useEffect, useRef} from 'react';
import {useIncomingNavLink} from './useIncomingNavLink';
import {AppState} from 'react-native';
import NetInfo from '@react-native-community/netinfo';

import type {TripRecord, TrustLevel} from '../models/domain';
import NativeLocationManager from '../native/NativeLocationManager';
import NativeOBDManager from '../native/NativeOBDManager';
import NativeTripSession from '../native/NativeTripSession';
import {syncDrAllowance} from '../services/entitlements/EntitlementService';
import {guarded} from '../services/errors/crashGuard';
import {loadRegionState, completeMissingHouses, refreshStaleRegions, releaseRegionDownloads} from '../services/maps/OfflineMapService';
import {clearDownloadPause, downloadStalled, pauseDownloads} from '../services/maps/downloadPause';
import {loadRegionRoads} from '../services/roads/RegionRoads';
import {loadAllHouses} from '../services/maps/houseDownload';
import {routingGraph} from '../services/roads/RegionGraph';
import {keepDistinctRoutes} from '../services/navigation/routeChoice';
import {decidePark, type ParkMemory} from '../services/navigation/parkHold';
import {distanceToRoute} from '../services/navigation/offRoute';
import {geometryStartsNear, placeFix} from '../services/navigation/placeFix';
import {isCountedTrip} from '../services/trips/tripCount';
import {loadLastPlace, rememberPlace} from '../services/navigation/lastPlace';
import {centerMovedFar, loadCenter, setLoadCenter} from '../services/maps/nearFirst';
import {areaMovedFar, loadArea} from '../services/maps/regionData';
import {pullRouteDr, startRouteDr, stepRouteDr, type RouteDrState} from '../services/navigation/routeDr';
import {progressAlong} from '../services/navigation/maneuver';
import {planTrip, rebuildIfOffRoute} from '../services/navigation/startTrip';
import {loadPlaces} from '../services/places/PlacesRepository';
import {loadSearchHistory} from '../services/search/SearchHistoryRepository';
import {matchToRoad} from '../services/roads/RoadMatcher';
import {settleMarker} from '../services/navigation/markerSettle';
import {streetRoutes} from '../services/roads/StreetRouter';
import {loadSettings, saveSettings, selectPersisted} from '../services/settings/SettingsRepository';
import {loadTrips, saveTrips} from '../services/trips/TripRepository';
import {enrichTrip, preferPlace} from '../services/trips/tripPlace';
import {useMapStore} from '../store/mapStore';
import {usePlacesStore} from '../store/placesStore';
import {useSearchHistoryStore} from '../store/searchHistoryStore';
import {useObdStore} from '../store/obdStore';
import {useSessionStore} from '../store/sessionStore';
import {useSettingsStore} from '../store/settingsStore';
import {useTripStore} from '../store/tripStore';
import {haversineMeters} from '../utils/geo';

const track: TripRecord['track'] = [];
let tripStartedAt = 0;
let gpsDistance = 0;
let drDistance = 0;
let maxSpeed = 0;
let lastPoint: {latitude: number; longitude: number; source: string} | null = null;
let lastShownAt = 0;
let notedTo = '';
let parkMemory: ParkMemory = {stillSince: 0, anchorLatitude: null, anchorLongitude: null};

export function useAppServices(): void {
  const hydrated = useRef(false);
  useIncomingNavLink();

  useEffect(() => {
    let alive = true;
    const boot = async () => {
      const remembered = await loadLastPlace();
      if (alive && remembered && useSessionStore.getState().displayLatitude == null) {
        useSessionStore.getState().setDisplay(remembered.latitude, remembered.longitude, null, false, null);
      }
      NativeLocationManager?.requestWhenInUse().catch(() => undefined);
      NativeTripSession?.startPreview();
      const live = await NativeLocationManager?.getLatestFix();
      if (
        alive &&
        live &&
        Number.isFinite(live.latitude) &&
        Number.isFinite(live.longitude) &&
        !(Math.abs(live.latitude) < 0.2 && Math.abs(live.longitude) < 0.2)
      ) {
        const stood = placeFix(live.latitude, live.longitude);
        useSessionStore.getState().setDisplay(stood.latitude, stood.longitude, null, false, null);
        rememberPlace(stood.latitude, stood.longitude);
      }
      const [settings, trips, regions, places, history] = await Promise.all([
        loadSettings(),
        loadTrips(),
        loadRegionState(),
        loadPlaces(),
        loadSearchHistory(),
      ]);
      if (!alive) {
        return;
      }
      useSettingsStore.getState().hydrate({...settings, hydrated: true});
      useTripStore.getState().setTrips(trips);
      useMapStore.getState().hydrateRegions(regions);
      usePlacesStore.getState().hydrate(places);
      useSearchHistoryStore.getState().hydrate(history);
      setLoadCenter(remembered);
      await reloadOfflineData();
      syncDrAllowance();
      hydrated.current = true;
      pauseDownloads();
      releaseRegionDownloads();
      clearDownloadPause();
      completeMissingHouses()
        .then(() => refreshStaleRegions())
        .catch(() => undefined);
    };
    boot().catch(() => {
      useSettingsStore.getState().setHydrated(true);
    });

    const settingsSub = useSettingsStore.subscribe(state => {
      if (!hydrated.current) {
        return;
      }
      saveSettings(selectPersisted(state)).catch(() => undefined);
      syncDrAllowance();
    });
    let wasOnline = false;
    const applyLink = (state: {isConnected: boolean | null; isInternetReachable: boolean | null}) => {
      const online = linkUp(state);
      if (online == null) {
        return;
      }
      const regained = online && !wasOnline;
      wasOnline = online;
      useMapStore.getState().setOnline(online);
      if (regained) {
        upgradeStreetRoute().catch(() => undefined);
      }
    };
    const appSub = AppState.addEventListener('change', next => {
      if (next === 'background') {
        NativeTripSession?.beginBackgroundWork?.();
        return;
      }
      if (next === 'active') {
        NativeTripSession?.endBackgroundWork?.();
        if (downloadStalled()) {
          pauseDownloads();
          releaseRegionDownloads();
          clearDownloadPause();
          setTimeout(() => {
            completeMissingHouses()
              .then(() => refreshStaleRegions())
              .catch(() => undefined);
          }, 600);
        }
      }
    });
    const netSub = NetInfo.addEventListener(applyLink);
    NetInfo.fetch().then(applyLink).catch(() => undefined);
    const probe = setInterval(() => {
      NetInfo.refresh().then(applyLink).catch(() => undefined);
    }, 4000);
    const gpsWait = setInterval(() => {
      if (useSessionStore.getState().displayLatitude != null) {
        return;
      }
      NativeLocationManager?.getLatestFix()
        .then(live => {
          if (
            !live ||
            !Number.isFinite(live.latitude) ||
            !Number.isFinite(live.longitude) ||
            (Math.abs(live.latitude) < 0.2 && Math.abs(live.longitude) < 0.2) ||
            useSessionStore.getState().displayLatitude != null
          ) {
            return;
          }
          const stood = placeFix(live.latitude, live.longitude);
          useSessionStore.getState().setDisplay(stood.latitude, stood.longitude, null, false, null);
          rememberPlace(stood.latitude, stood.longitude);
        })
        .catch(() => undefined);
    }, 2000);
    const downloadWatch = setInterval(() => {
      const busy = Object.values(useMapStore.getState().regions).some(region => region.status === 'downloading');
      if (!busy || !downloadStalled()) {
        return;
      }
      pauseDownloads();
      releaseRegionDownloads();
      clearDownloadPause();
      completeMissingHouses()
        .then(() => refreshStaleRegions())
        .catch(() => undefined);
    }, 20_000);
    const obd = NativeOBDManager;
    const deviceSub = obd?.onDevice(guarded('obd-device', device => useObdStore.getState().upsertDevice(device)));
    const stateSub = obd?.onState(
      guarded('obd-state', event => useObdStore.getState().setState(event.state, event.message)),
    );
    const dataSub = obd?.onData(guarded('obd-data', snapshot => useObdStore.getState().setSnapshot(snapshot)));
    const sessionSub = NativeTripSession?.onSnapshot(guarded('trip-snapshot', snapshot => {
      if (!snapshotUsable(snapshot)) {
        return;
      }
      const manual = snapshot.manual === true;
      if (!manual && Date.now() - placedAt < 1500) {
        // Emitted before the native side took the driver's point; it would pull the car back.
        return;
      }
      if (manual !== useSessionStore.getState().manualHere) {
        useSessionStore.getState().setManualHere(manual);
      }
      const trust = snapshot.trust as TrustLevel;
      const stood = placeFix(snapshot.latitude, snapshot.longitude);
      let latitude = stood.latitude;
      let longitude = stood.longitude;
      let roadName: string | null = null;
      let applied = false;
      let crossTrackM: number | null = null;
      const alongRoute =
        snapshot.hasEstimate && snapshot.source === 'dr' ? followRouteDr(snapshot, latitude, longitude) : null;
      if (snapshot.source !== 'dr') {
        routeDr = null;
      }
      if (alongRoute) {
        latitude = alongRoute.latitude;
        longitude = alongRoute.longitude;
        applied = true;
      } else if (snapshot.hasEstimate && (snapshot.source === 'dr' || snapshot.source === 'blended')) {
        const match = matchToRoad(
          routingGraph(),
          latitude,
          longitude,
          snapshot.accuracy,
          snapshot.confidence,
        );
        if (match) {
          latitude = match.latitude;
          longitude = match.longitude;
          roadName = match.roadName;
          applied = match.applied;
          crossTrackM = match.crossTrackM;
        }
      }
      const liveSnapshot = {...snapshot, trust, latitude, longitude};
      const rawFix =
        Number.isFinite(snapshot.gpsLatitude) &&
        Number.isFinite(snapshot.gpsLongitude) &&
        !(Math.abs(snapshot.gpsLatitude) < 0.2 && Math.abs(snapshot.gpsLongitude) < 0.2);
      const routeLine = useSessionStore.getState().route?.coordinates;
      const farFromLine =
        routeLine != null && routeLine.length > 1 && distanceToRoute(routeLine, latitude, longitude) > 30_000;
      const routeStartsAway =
        routeLine != null &&
        routeLine.length > 1 &&
        !geometryStartsNear(routeLine, latitude, longitude, 50_000);
      const placed = useSessionStore.getState().displayLatitude != null;
      const carried =
        placed && (snapshot.source === 'dr' || snapshot.source === 'blended' || snapshot.source === 'held');
      if (stood.replaced) {
        useSessionStore.getState().setLiveFix(liveSnapshot, latitude, longitude, null, false, null);
        recoverFarRoute(latitude, longitude);
      } else if (snapshot.hasEstimate && (snapshot.hasGps || carried)) {
        const held = holdOrFollow(snapshot, latitude, longitude);
        const session = useSessionStore.getState();
        const now = Date.now();
        const gapS = lastShownAt > 0 ? (now - lastShownAt) / 1000 : 0;
        lastShownAt = now;
        const jump =
          session.displayLatitude != null && session.displayLongitude != null
            ? haversineMeters(session.displayLatitude, session.displayLongitude, held.latitude, held.longitude)
            : 0;
        const shown = session.locked
          ? held
          : jump > 5_000
            ? {latitude: held.latitude, longitude: held.longitude}
            : settleMarker({
                fromLatitude: session.displayLatitude,
                fromLongitude: session.displayLongitude,
                latitude: held.latitude,
                longitude: held.longitude,
                gapS,
                speedMps: snapshot.speedMps,
                trustFix:
                  snapshot.source === 'gps' || snapshot.source === 'blended',
              });
        session.setLiveFix(liveSnapshot, shown.latitude, shown.longitude, roadName, applied, crossTrackM);
        if (snapshot.hasGps) {
          rememberPlace(shown.latitude, shown.longitude);
          if (centerMovedFar(shown.latitude, shown.longitude)) {
            setLoadCenter({latitude: shown.latitude, longitude: shown.longitude});
            reloadOfflineData().catch(() => undefined);
          }
          if (areaMovedFar(shown.latitude, shown.longitude)) {
            loadArea(shown.latitude, shown.longitude).catch(() => undefined);
          }
        }
        rememberPoint(snapshot, shown.latitude, shown.longitude);
        rememberCalibration(snapshot);
        if (snapshot.hasGps && snapshot.trust === 'trusted') {
          if (farFromLine || routeStartsAway) {
            recoverFarRoute(shown.latitude, shown.longitude);
          } else {
            rebuildIfOffRoute(shown.latitude, shown.longitude, snapshot.speedMps, snapshot.navigationActive).catch(
              () => undefined,
            );
          }
        }
      } else if (rawFix && useSessionStore.getState().displayLatitude == null) {
        const stoodRaw = placeFix(snapshot.gpsLatitude, snapshot.gpsLongitude);
        useSessionStore.getState().setLiveFix(liveSnapshot, stoodRaw.latitude, stoodRaw.longitude, null, false, null);
        rememberPlace(stoodRaw.latitude, stoodRaw.longitude);
      } else {
        useSessionStore.getState().setSnapshot(liveSnapshot);
      }
      if (!snapshot.navigationActive && track.length > 1) {
        flushTrip();
      }
    }));

    return () => {
      alive = false;
      settingsSub();
      appSub.remove();
      netSub();
      clearInterval(probe);
      clearInterval(gpsWait);
      clearInterval(downloadWatch);
      deviceSub?.remove();
      stateSub?.remove();
      dataSub?.remove();
      sessionSub?.remove();
    };
  }, []);
}

/** A NaN reaching the map aborts MapLibre natively; such a sample is dropped whole. */
function snapshotUsable(snapshot: {
  latitude: number;
  longitude: number;
  heading: number;
  accuracy: number;
  speedMps: number;
}): boolean {
  return (
    snapshot != null &&
    Number.isFinite(snapshot.latitude) &&
    Number.isFinite(snapshot.longitude) &&
    Math.abs(snapshot.latitude) <= 90 &&
    Math.abs(snapshot.longitude) <= 180 &&
    Number.isFinite(snapshot.heading) &&
    Number.isFinite(snapshot.accuracy) &&
    Number.isFinite(snapshot.speedMps)
  );
}

let routeDr: {line: Array<[number, number]>; state: RouteDrState; pulls: number} | null = null;
let placedAt = 0;

/**
 * "I am here": the driver puts the car where it really is when GPS or the network fix is wrong.
 * GPS that disagrees is ignored until it comes back near this point or the driver releases it.
 */
export function placeHere(latitude: number, longitude: number): void {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return;
  }
  placedAt = Date.now();
  NativeTripSession?.setManualPosition?.(latitude, longitude);
  parkMemory = {stillSince: 0, anchorLatitude: null, anchorLongitude: null};
  routeDr = null;
  lastShownAt = 0;
  const session = useSessionStore.getState();
  session.unlockPosition();
  session.setManualHere(true);
  session.setDisplay(latitude, longitude, null, false, null);
  session.setFollow(true);
  rememberPlace(latitude, longitude);
  if (centerMovedFar(latitude, longitude)) {
    setLoadCenter({latitude, longitude});
    reloadOfflineData().catch(() => undefined);
  }
  if (areaMovedFar(latitude, longitude)) {
    loadArea(latitude, longitude).catch(() => undefined);
  }
  if (session.driving) {
    rebuildIfOffRoute(latitude, longitude, 0, true).catch(() => undefined);
  }
}

/** Gives the position back to GPS. */
export function releaseHere(): void {
  placedAt = 0;
  NativeTripSession?.clearManualPosition?.();
  useSessionStore.getState().setManualHere(false);
}

/** While jammed on an active route, the estimate moves along the route line. Null once the car leaves it. */
function followRouteDr(
  snapshot: {navigationActive: boolean; accuracy: number; networkPulls?: number},
  latitude: number,
  longitude: number,
): {latitude: number; longitude: number} | null {
  const session = useSessionStore.getState();
  const line = session.route?.coordinates;
  if (!snapshot.navigationActive || !line || line.length < 2) {
    routeDr = null;
    return null;
  }
  const pulls = snapshot.networkPulls ?? 0;
  if (!routeDr || routeDr.line !== line) {
    const fromLat = session.displayLatitude ?? latitude;
    const fromLon = session.displayLongitude ?? longitude;
    routeDr = {line, state: startRouteDr(progressAlong(line, fromLat, fromLon), {latitude, longitude}), pulls};
  } else if (routeDr.pulls !== pulls) {
    const projected = progressAlong(line, latitude, longitude);
    routeDr = {line, state: pullRouteDr(routeDr.state, projected, {latitude, longitude}, snapshot.accuracy), pulls};
  }
  const next = stepRouteDr(routeDr.state, line, {latitude, longitude}, snapshot.accuracy);
  routeDr = {line, state: next.state, pulls};
  return next.point;
}

let offlineReload: Promise<void> | null = null;

/** Loads saved streets and houses nearest the load center first. One reload runs at a time. */
function reloadOfflineData(): Promise<void> {
  if (!offlineReload) {
    const center = loadCenter();
    offlineReload = Promise.all([
      loadRegionRoads().catch(() => undefined),
      loadAllHouses().catch(() => undefined),
      center ? loadArea(center.latitude, center.longitude).catch(() => undefined) : Promise.resolve(),
    ])
      .then(() => undefined)
      .finally(() => {
        offlineReload = null;
      });
  }
  return offlineReload;
}

function linkUp(state: {isConnected: boolean | null; isInternetReachable: boolean | null}): boolean | null {
  if (state.isConnected == null && state.isInternetReachable == null) {
    return null;
  }
  if (state.isConnected === false) {
    return false;
  }
  if (state.isConnected === true) {
    return true;
  }
  if (state.isInternetReachable === false) {
    return false;
  }
  if (state.isInternetReachable === true) {
    return true;
  }
  return null;
}

let recoveringRoute = false;

function recoverFarRoute(latitude: number, longitude: number): void {
  const session = useSessionStore.getState();
  const route = session.route;
  const destinationLat = session.destinationLatitude;
  const destinationLon = session.destinationLongitude;
  if (recoveringRoute || !route || destinationLat == null || destinationLon == null) {
    return;
  }
  if (geometryStartsNear(route.coordinates, latitude, longitude, 50_000)) {
    return;
  }
  recoveringRoute = true;
  planTrip(latitude, longitude, destinationLat, destinationLon)
    .then(planned => {
      const current = useSessionStore.getState();
      if (current.destinationLatitude !== destinationLat || current.destinationLongitude !== destinationLon) {
        return;
      }
      if (!planned || !geometryStartsNear(planned.coordinates, latitude, longitude, 50_000)) {
        return;
      }
      current.setRoute(planned, current.destinationName, {latitude: destinationLat, longitude: destinationLon});
    })
    .finally(() => {
      recoveringRoute = false;
    });
}

async function upgradeStreetRoute(): Promise<void> {
  const session = useSessionStore.getState();
  const route = session.route;
  const latitude = session.destinationLatitude;
  const longitude = session.destinationLongitude;
  const originLat = session.displayLatitude;
  const originLon = session.displayLongitude;
  if (!route || route.via !== 'graph' || latitude == null || longitude == null) {
    return;
  }
  if (originLat == null || originLon == null) {
    return;
  }
  const name = session.destinationName;
  try {
    const alongStreets = await streetRoutes(originLat, originLon, latitude, longitude);
    const chosen = alongStreets[0];
    if (!chosen) {
      return;
    }
    const current = useSessionStore.getState();
    if (current.route?.via !== 'graph' || current.destinationName !== name) {
      return;
    }
    const finished = keepDistinctRoutes(alongStreets.map(street => ({...street, via: 'street' as const})));
    current.setAlternatives(finished);
    current.setRoute(finished[0], name, {latitude, longitude});
  } catch {
    // The graph line stays until the street router answers.
  }
}

function holdOrFollow(
  snapshot: {
    navigationActive: boolean;
    hasSpeed: boolean;
    speedMps: number;
    heading: number;
    speedSource: string;
  },
  latitude: number,
  longitude: number,
): {latitude: number; longitude: number} {
  const settings = useSettingsStore.getState();
  const session = useSessionStore.getState();
  const obd = useObdStore.getState().snapshot;
  const engineRunning = obd?.hasRpm ? obd.rpm > 250 : null;
  const decision = decidePark(
    {
      now: Date.now(),
      navigationActive: snapshot.navigationActive,
      autoLock: settings.autoLockParked,
      autoUnlockGps: settings.autoUnlockGps,
      locked: session.locked,
      manualLock: session.manualLock,
      lockLatitude: session.lockLatitude,
      lockLongitude: session.lockLongitude,
      latitude,
      longitude,
      hasSpeed: snapshot.hasSpeed,
      speedMps: snapshot.speedMps,
      speedSource: snapshot.speedSource,
      engineRunning,
      movedM:
        session.displayLatitude != null && session.displayLongitude != null
          ? haversineMeters(session.displayLatitude, session.displayLongitude, latitude, longitude)
          : 0,
    },
    parkMemory,
  );
  parkMemory = decision.memory;
  if (decision.action === 'unlock') {
    session.unlockPosition();
  }
  if (decision.action === 'lock') {
    session.lockPosition(decision.latitude, decision.longitude, snapshot.heading, false);
  }
  return {latitude: decision.latitude, longitude: decision.longitude};
}

function rememberCalibration(snapshot: {
  navigationActive: boolean;
  trust: string;
  speedSource: string;
  hasSpeed: boolean;
}): void {
  if (!snapshot.navigationActive) {
    return;
  }
  if (snapshot.trust !== 'trusted' || snapshot.speedSource !== 'obd' || !snapshot.hasSpeed) {
    return;
  }
  if (useObdStore.getState().state !== 'ready') {
    return;
  }
  const carId = 'vehicle';
  const adapterId = useObdStore.getState().devices[0]?.id ?? 'adapter';
  useSettingsStore.getState().setCalibration({carId, adapterId, at: Date.now()});
}

function rememberPoint(
  snapshot: {navigationActive: boolean; source: string; speedMps: number; timestamp: number},
  latitude: number,
  longitude: number,
): void {
  if (!snapshot.navigationActive) {
    return;
  }
  const destination = useSessionStore.getState().destinationName;
  if (destination) {
    notedTo = destination;
  }
  if (tripStartedAt === 0) {
    tripStartedAt = snapshot.timestamp;
  }
  maxSpeed = Math.max(maxSpeed, snapshot.speedMps);
  if (lastPoint) {
    const step = haversineMeters(lastPoint.latitude, lastPoint.longitude, latitude, longitude);
    if (snapshot.source === 'dr' || snapshot.source === 'blended') {
      drDistance += step;
    } else if (snapshot.source === 'gps') {
      gpsDistance += step;
    }
  }
  const point = {latitude, longitude, source: snapshot.source};
  if (!lastPoint || haversineMeters(lastPoint.latitude, lastPoint.longitude, latitude, longitude) > 8) {
    track.push(point);
    lastPoint = point;
  }
}

export function saveOpenTrip(): void {
  flushTrip(true);
}

function flushTrip(force = false): void {
  if (track.length < 2 && !force) {
    resetBuffer();
    return;
  }
  if (track.length === 0) {
    if (lastPoint) {
      track.push(lastPoint);
    } else {
      resetBuffer();
      return;
    }
  }
  if (!isCountedTrip({distanceM: gpsDistance + drDistance})) {
    // 0 m "trips" (the car never moved) are not kept.
    resetBuffer();
    return;
  }
  const endedAt = Date.now();
  const drafted = enrichTrip({
    id: `${tripStartedAt}`,
    startedAt: tripStartedAt,
    endedAt,
    distanceM: gpsDistance + drDistance,
    durationS: Math.max(1, (endedAt - tripStartedAt) / 1000),
    gpsDistanceM: gpsDistance,
    drDistanceM: drDistance,
    maxSpeedMps: maxSpeed,
    track: [...track],
  });
  const trip: TripRecord = {...drafted, toName: preferPlace(drafted.toName, notedTo)};
  const next = [trip, ...useTripStore.getState().trips];
  useTripStore.getState().setTrips(next);
  saveTrips(next).catch(() => undefined);
  resetBuffer();
}

function resetBuffer(): void {
  track.length = 0;
  tripStartedAt = 0;
  gpsDistance = 0;
  drDistance = 0;
  maxSpeed = 0;
  lastPoint = null;
  notedTo = '';
}
