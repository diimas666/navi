import {create} from 'zustand';

import {uiCopy} from '../i18n/uiCopy';
import type {Place, RoutePlan, TrustLevel} from '../models/domain';
import {liveFixQuiet} from '../services/navigation/liveFix';
import {useSettingsStore} from './settingsStore';
import type {NativeSnapshot} from '../native/NativeTripSession';

type SessionState = {
  snapshot: NativeSnapshot | null;
  displayLatitude: number | null;
  displayLongitude: number | null;
  roadName: string | null;
  roadApplied: boolean;
  crossTrackM: number | null;
  route: RoutePlan | null;
  alternatives: RoutePlan[];
  routeMissing: boolean;
  routeNote: string | null;
  destinationName: string | null;
  destinationLatitude: number | null;
  destinationLongitude: number | null;
  driving: boolean;
  hudWake: number;
  stops: Place[];
  follow: boolean;
  recording: boolean;
  locked: boolean;
  manualLock: boolean;
  lockLatitude: number | null;
  lockLongitude: number | null;
  lockHeading: number;
  /** The driver placed the car by hand ("I am here"). */
  manualHere: boolean;
  /** Start point A the driver picked for the route. Null means the route starts at the car. */
  origin: Place | null;
  setOrigin: (origin: Place | null) => void;
  setManualHere: (manual: boolean) => void;
  setSnapshot: (snapshot: NativeSnapshot) => void;
  setDisplay: (latitude: number, longitude: number, roadName: string | null, applied: boolean, crossTrackM: number | null) => void;
  setLiveFix: (
    snapshot: NativeSnapshot,
    latitude: number,
    longitude: number,
    roadName: string | null,
    applied: boolean,
    crossTrackM: number | null,
  ) => void;
  setRoute: (
    route: RoutePlan | null,
    destinationName: string | null,
    at?: {latitude: number; longitude: number},
  ) => void;
  setAlternatives: (routes: RoutePlan[]) => void;
  markRouteMissing: (note?: string) => void;
  setDriving: (driving: boolean) => void;
  bumpHud: () => void;
  setStops: (stops: Place[]) => void;
  setFollow: (follow: boolean) => void;
  setRecording: (recording: boolean) => void;
  lockPosition: (latitude: number, longitude: number, heading: number, manual?: boolean) => void;
  unlockPosition: () => void;
  resetRoute: () => void;
};

export const useSessionStore = create<SessionState>(set => ({
  snapshot: null,
  displayLatitude: null,
  displayLongitude: null,
  roadName: null,
  roadApplied: false,
  crossTrackM: null,
  route: null,
  alternatives: [],
  routeMissing: false,
  routeNote: null,
  destinationName: null,
  destinationLatitude: null,
  destinationLongitude: null,
  driving: false,
  hudWake: 0,
  stops: [],
  follow: true,
  recording: false,
  locked: false,
  manualLock: false,
  lockLatitude: null,
  lockLongitude: null,
  lockHeading: 0,
  manualHere: false,
  origin: null,
  setOrigin: origin => set({origin}),
  setManualHere: manualHere => set({manualHere}),
  setSnapshot: snapshot => set({snapshot}),
  setDisplay: (displayLatitude, displayLongitude, roadName, roadApplied, crossTrackM) =>
    validPoint(displayLatitude, displayLongitude)
      ? set({displayLatitude, displayLongitude, roadName, roadApplied, crossTrackM})
      : undefined,
  setLiveFix: (snapshot, displayLatitude, displayLongitude, roadName, roadApplied, crossTrackM) =>
    set(state => {
      if (!validPoint(displayLatitude, displayLongitude)) {
        return {snapshot};
      }
      return liveFixQuiet(state, snapshot, displayLatitude, displayLongitude, roadName, roadApplied, crossTrackM)
        ? state
        : {snapshot, displayLatitude, displayLongitude, roadName, roadApplied, crossTrackM};
    }),
  setRoute: (route, destinationName, at) =>
    set({
      route,
      destinationName,
      routeMissing: false,
      routeNote: null,
      destinationLatitude: at?.latitude ?? null,
      destinationLongitude: at?.longitude ?? null,
    }),
  setAlternatives: alternatives => set({alternatives}),
  markRouteMissing: note =>
    set({
      route: null,
      alternatives: [],
      driving: false,
      routeMissing: true,
      routeNote: note ?? uiCopy(useSettingsStore.getState().language).routeMissing,
    }),
  setDriving: driving => set({driving}),
  bumpHud: () => set(state => ({hudWake: state.hudWake + 1})),
  setStops: stops => set({stops}),
  setFollow: follow => set({follow}),
  setRecording: recording => set({recording}),
  lockPosition: (lockLatitude, lockLongitude, lockHeading, manual = false) =>
    set({locked: true, manualLock: manual, lockLatitude, lockLongitude, lockHeading}),
  unlockPosition: () => set({locked: false, manualLock: false}),
  resetRoute: () =>
    set({
      route: null,
      alternatives: [],
      destinationName: null,
      destinationLatitude: null,
      destinationLongitude: null,
      driving: false,
      stops: [],
      routeMissing: false,
      routeNote: null,
    }),
}));

/** The marker and camera go straight to MapLibre, which aborts on NaN or out-of-range points. */
function validPoint(latitude: number, longitude: number): boolean {
  return (
    Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180
  );
}

export function trustLabel(trust: TrustLevel): string {
  const copy = uiCopy(useSettingsStore.getState().language);
  switch (trust) {
    case 'trusted':
      return copy.trustTrusted;
    case 'degraded':
      return copy.trustDegraded;
    case 'untrusted':
      return copy.trustUntrusted;
    case 'lost':
      return copy.trustLost;
  }
}
