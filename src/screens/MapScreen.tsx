import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Keyboard, Pressable, StyleSheet, Text, View} from 'react-native';
import type {CompositeScreenProps} from '@react-navigation/native';
import type {BottomTabScreenProps} from '@react-navigation/bottom-tabs';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';

import {AlongSheet} from '../components/AlongSheet';
import {BottomSheet} from '../components/BottomSheet';
import {DestinationBar} from '../components/DestinationBar';
import {HotPlaces} from '../components/HotPlaces';
import {MapControls} from '../components/MapControls';
import {NaviMap} from '../components/NaviMap';
import {OriginChip, SwapButton} from '../components/OriginChip';
import {ManeuverBanner} from '../components/ManeuverBanner';
import {MapCoach} from '../components/MapCoach';
import {TripPanel} from '../components/TripPanel';
import {TripReadout} from '../components/TripReadout';
import {offRoadEta, StatusIcons} from '../components/SystemStatus';
import type {Place, RoutePlan, TrustLevel} from '../models/domain';
import NativeTripSession from '../native/NativeTripSession';
import {confirmTrip, startTripTo} from '../services/navigation/startTrip';
import {originFromMap, stopsForDeparture} from '../services/navigation/routeOrigin';
import {saveSettings, selectPersisted} from '../services/settings/SettingsRepository';
import {lineOffsetM, nextCues, progressAlong, type ManeuverCue} from '../services/navigation/maneuver';
import {streetFromInstruction} from '../services/navigation/instruction';
import {jamNotice} from '../services/navigation/jamNotice';
import {JamPill} from '../components/JamPill';
import {speakManeuver, stopManeuverSpeech} from '../services/navigation/speakCue';
import {speedLimitKmh} from '../services/navigation/speedLimit';
import {isNightAt} from '../services/maps/sun';
import {cameraAheadMeters} from '../services/maps/speedCameras';
import {zoomFor} from '../services/maps/driveZoom';
import {RouteNeedBanner} from '../components/RouteNeedBanner';
import {coverageGapAhead, missingRegionsAlong} from '../services/maps/regionCoverage';
import {snapPlaceToHouse} from '../services/maps/houses';
import type {NearbyPlace} from '../services/maps/nearbyPlaces';
import {clearOpenNav, loadOpenNav, saveOpenNav} from '../services/navigation/openNav';
import {placeHere, releaseHere, saveOpenTrip} from '../hooks/useAppServices';
import {resolveLanguage} from '../i18n/settingsCopy';
import {uiCopy} from '../i18n/uiCopy';
import {openAdapterSetup} from '../navigation/navigationRef';
import type {MainTabParamList, RootStackParamList} from '../navigation/types';
import {useLinkStore} from '../store/linkStore';
import {useMapStore} from '../store/mapStore';
import {useSearchHistoryStore} from '../store/searchHistoryStore';
import {useObdStore} from '../store/obdStore';
import {useSessionStore} from '../store/sessionStore';
import {useSettingsStore} from '../store/settingsStore';
import {useUiStore} from '../store/uiStore';
import {haversineMeters} from '../utils/geo';
import {useTheme} from '../theme/ThemeProvider';
import {type} from '../theme/typography';
type Props = CompositeScreenProps<
  BottomTabScreenProps<MainTabParamList, 'Map'>,
  NativeStackScreenProps<RootStackParamList>
>;

export function MapScreen({navigation}: Props) {
  const {colors} = useTheme();
  const snapshot = useSessionStore(state => state.snapshot);
  const latitude = useSessionStore(state => state.displayLatitude);
  const longitude = useSessionStore(state => state.displayLongitude);
  const crossTrackM = useSessionStore(state => state.crossTrackM);
  const route = useSessionStore(state => state.route);
  const routeMissing = useSessionStore(state => state.routeMissing);
  const routeNote = useSessionStore(state => state.routeNote);
  const destinationName = useSessionStore(state => state.destinationName);
  const roadName = useSessionStore(state => state.roadName);
  const follow = useSessionStore(state => state.follow);
  const baseZoom = useSettingsStore(state => state.baseZoom);
  const keepManualZoom = useSettingsStore(state => state.keepManualZoom);
  const gpsCheck = useSettingsStore(state => state.gpsCheck);
  const mapCoach = useSettingsStore(state => state.mapCoach);
  const coachSeen = useSettingsStore(state => state.coachSeen);
  const [coachVisible, setCoachVisible] = useState(false);
  const language = useSettingsStore(state => state.language);
  const copy = uiCopy(language);
  const alternatives = useSessionStore(state => state.alternatives);
  const locked = useSessionStore(state => state.locked);
  const manualLock = useSessionStore(state => state.manualLock);
  const voice = useSettingsStore(state => state.voice);
  const adapterState = useObdStore(state => state.state);
  const adapterReady = adapterState === 'ready';
  const online = useMapStore(state => state.online);
  const linkKnown = useMapStore(state => state.linkKnown);
  const zoomRef = useRef(baseZoom);
  const [zoomToken, setZoomToken] = useState(0);
  const [picking, setPicking] = useState(false);
  const [placing, setPlacing] = useState(false);
  const manualHere = useSessionStore(state => state.manualHere);
  const origin = useSessionStore(state => state.origin);
  const [originOpen, setOriginOpen] = useState(false);
  // The driver touched point A in this preview: a route then waits for «Поїхали», even after ×.
  const [originTouched, setOriginTouched] = useState(false);
  const [pickingOrigin, setPickingOrigin] = useState(false);
  const showOrigin = originOpen || origin != null;
  const [driving, setDriving] = useState(false);
  const [target, setTarget] = useState<Place | null>(null);
  const [keyboard, setKeyboard] = useState(0);
  const [searching, setSearching] = useState(false);
  const [coachStep, setCoachStep] = useState(0);
  const [traveledM, setTraveledM] = useState(0);
  const [headingUp, setHeadingUp] = useState(true);
  const [buildings3d, setBuildings3d] = useState(false);
  const [fitToken, setFitToken] = useState(0);
  const hudWake = useSessionStore(state => state.hudWake);
  const stops = useSessionStore(state => state.stops);
  const [alongOpen, setAlongOpen] = useState(false);
  const incomingToken = useLinkStore(state => state.token);
  const movedAt = useRef(0);
  const touching = useRef(false);
  const nightHold = useRef(false);
  const trust = (snapshot?.trust ?? 'lost') as TrustLevel;
  const drActive = snapshot?.source === 'dr' || snapshot?.source === 'blended';
  const located = latitude != null && longitude != null;
  const centerLat = latitude ?? 0;
  const centerLon = longitude ?? 0;
  const offGraph = snapshot?.hasEstimate === true && crossTrackM != null && crossTrackM > 80;
  const shownLat = centerLat;
  const shownLon = centerLon;
  const shownHeading = snapshot?.heading ?? 0;
  const liveSpeed = snapshot?.hasSpeed ? snapshot.speedMps : 0;
  const speedMps = liveSpeed;
  const [offlineNote, setOfflineNote] = useState(false);
  const offlineOnce = useRef(false);
  const arriveHold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastFix = useRef<{lat: number; lon: number} | null>(null);
  const departedAt = useRef(0);
  if (located && follow && !keepManualZoom && !touching.current) {
    zoomRef.current = zoomFor(baseZoom, liveSpeed);
  }

  useEffect(() => {
    if (!route) {
      return;
    }
    movedAt.current = Date.now();
  }, [route]);

  useEffect(() => {
    if (!mapCoach) {
      return;
    }
    setCoachVisible(true);
    setCoachStep(0);
  }, [mapCoach]);

  useEffect(() => {
    if (latitude == null || longitude == null) {
      return;
    }
    const previous = lastFix.current;
    lastFix.current = {lat: latitude, lon: longitude};
    if (!previous) {
      return;
    }
    const step = haversineMeters(previous.lat, previous.lon, latitude, longitude);
    if (step < 4 || step > 400) {
      return;
    }
    setTraveledM(value => value + step);
  }, [latitude, longitude]);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardWillShow', event => {
      setKeyboard(event.endCoordinates.height);
    });
    const hide = Keyboard.addListener('keyboardWillHide', () => setKeyboard(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  useEffect(() => {
    if (!located) {
      return;
    }
    zoomRef.current = baseZoom;
    setZoomToken(token => token + 1);
  }, [baseZoom, located]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (touching.current || useSessionStore.getState().follow) {
        return;
      }
      const settings = useSettingsStore.getState();
      if (useSessionStore.getState().route && !driving) {
        return;
      }
      if (Date.now() - movedAt.current < settings.autoReturnSeconds * 1000) {
        return;
      }
      if (!settings.keepManualZoom) {
        const speed = useSessionStore.getState().snapshot?.speedMps ?? 0;
        zoomRef.current = zoomFor(settings.baseZoom, speed);
        setZoomToken(token => token + 1);
      }
      useSessionStore.getState().setFollow(true);
    }, 200);
    return () => clearInterval(timer);
  }, [driving]);

  const routeKey = route ? `${route.distanceM}:${route.coordinates.length}` : '';
  const previewKey = route ? `${route.distanceM}:${route.durationS}:${route.coordinates.length}` : '';
  useEffect(() => {
    if (route) {
      return;
    }
    setDriving(false);
    setBuildings3d(false);
    useSessionStore.getState().setDriving(false);
  }, [routeKey]);

  const previewRoute = useCallback((place: Place) => {
    place = snapPlaceToHouse(place);
    setTarget(place);
    setPicking(false);
    setPickingOrigin(false);
    setDriving(false);
    movedAt.current = Date.now();
    if (place.kind !== 'here') {
      // "My location" put in as a destination by ⇅ is not a search the driver made.
      useSearchHistoryStore.getState().remember(place);
    }
    useSessionStore.getState().setStops([]);
    useSessionStore.getState().resetRoute();
    useSessionStore.getState().setFollow(false);
    startTripTo(place)
      .then(result => {
        if (result === 'ok') {
          setFitToken(token => token + 1);
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const place = useLinkStore.getState().pending;
    if (!place) {
      return;
    }
    useLinkStore.getState().clear();
    previewRoute(place);
  }, [incomingToken]);

  useEffect(() => {
    let alive = true;
    loadOpenNav()
      .then(nav => {
        if (!alive || !nav || useSessionStore.getState().route) {
          return;
        }
        useSessionStore.getState().setStops(nav.stops);
        setTarget(nav.destination);
        startTripTo(nav.destination)
          .then(result => {
            if (!alive || result !== 'ok') {
              return;
            }
            confirmTrip().catch(() => undefined);
            setHeadingUp(true);
            useSessionStore.getState().setFollow(true);
            setDriving(true);
            useSessionStore.getState().setDriving(true);
            useSessionStore.getState().bumpHud();
          })
          .catch(() => undefined);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const addStop = useCallback((place: Place) => {
    const dest = destinationPlace(target, destinationName);
    if (!dest) {
      return;
    }
    const stops = [...useSessionStore.getState().stops, place];
    useSessionStore.getState().setStops(stops);
    startTripTo(dest)
      .then(result => {
        if (result === 'ok') {
          saveOpenNav({destination: dest, stops}).catch(() => undefined);
        }
      })
      .catch(() => undefined);
  }, [destinationName, target]);

  const goLive = useCallback(() => {
    confirmTrip().catch(() => undefined);
    setHeadingUp(true);
    zoomRef.current = zoomFor(useSettingsStore.getState().baseZoom, useSessionStore.getState().snapshot?.speedMps ?? 0);
    setZoomToken(token => token + 1);
    movedAt.current = Date.now();
    departedAt.current = Date.now();
    useSessionStore.getState().setFollow(true);
    useSessionStore.getState().unlockPosition();
    setDriving(true);
    useSessionStore.getState().setDriving(true);
    useSessionStore.getState().bumpHud();
    const dest = destinationPlace(target, destinationName);
    if (dest) {
      saveOpenNav({destination: dest, stops: useSessionStore.getState().stops}).catch(() => undefined);
    }
  }, [destinationName, target]);

  const depart = useCallback(() => {
    const session = useSessionStore.getState();
    const start = session.origin;
    const dest = destinationPlace(target, destinationName);
    if (!start || !dest) {
      goLive();
      return;
    }
    // Live guidance follows the car. Point A becomes the first stop, so the car is led to A and then to B.
    const before = session.stops;
    const car =
      session.displayLatitude != null && session.displayLongitude != null
        ? {latitude: session.displayLatitude, longitude: session.displayLongitude}
        : null;
    session.setStops(stopsForDeparture(start, before, car));
    session.setOrigin(null);
    setOriginOpen(false);
    setPickingOrigin(false);
    startTripTo(dest)
      .then(result => {
        if (result === 'ok') {
          goLive();
          return;
        }
        // No route from the car: keep the A→B preview as it was.
        const now = useSessionStore.getState();
        now.setStops(before);
        now.setOrigin(start);
        startTripTo(dest).catch(() => undefined);
      })
      .catch(() => undefined);
  }, [destinationName, goLive, target]);

  const cancelTrip = useCallback(() => {
    if (arriveHold.current) {
      clearTimeout(arriveHold.current);
      arriveHold.current = null;
    }
    saveOpenTrip();
    stopManeuverSpeech();
    setDriving(false);
    useSessionStore.getState().setDriving(false);
    setAlongOpen(false);
    setBuildings3d(false);
    setTarget(null);
    setPicking(false);
    setPickingOrigin(false);
    setOriginOpen(false);
    setOriginTouched(false);
    useSessionStore.getState().setOrigin(null);
    useSessionStore.getState().resetRoute();
    clearOpenNav().catch(() => undefined);
    NativeTripSession?.stopNavigation();
  }, []);

  const onBuildings = useCallback(() => {
    setBuildings3d(current => {
      const next = !current;
      if (next && zoomRef.current < 15.5) {
        zoomRef.current = 16.2;
        setZoomToken(token => token + 1);
      }
      return next;
    });
  }, []);
  const onOverview = useCallback(() => {
    useSessionStore.getState().setFollow(false);
    setFitToken(token => token + 1);
  }, []);
  const onHeading = useCallback(() => {
    setHeadingUp(true);
    movedAt.current = Date.now();
    useSessionStore.getState().setFollow(true);
  }, []);
  const onNorth = useCallback(() => setHeadingUp(false), []);
  const onLock = useCallback(() => {
    const session = useSessionStore.getState();
    if (session.manualLock) {
      session.unlockPosition();
      return;
    }
    if (session.displayLatitude == null || session.displayLongitude == null) {
      return;
    }
    session.lockPosition(
      session.displayLatitude,
      session.displayLongitude,
      session.snapshot?.heading ?? 0,
      true,
    );
  }, []);
  const openAlong = useCallback(() => setAlongOpen(true), []);
  const onFollow = useCallback(() => {
    const settings = useSettingsStore.getState();
    if (!settings.keepManualZoom) {
      const speed = useSessionStore.getState().snapshot?.speedMps ?? 0;
      zoomRef.current = zoomFor(settings.baseZoom, speed);
      setZoomToken(token => token + 1);
    }
    movedAt.current = Date.now();
    useSessionStore.getState().setFollow(true);
  }, []);
  const onZoomIn = useCallback(() => {
    zoomRef.current = Math.min(18, zoomRef.current + 1);
    movedAt.current = Date.now();
    setZoomToken(token => token + 1);
  }, []);
  const onZoomOut = useCallback(() => {
    zoomRef.current = Math.max(12, zoomRef.current - 1);
    movedAt.current = Date.now();
    setZoomToken(token => token + 1);
  }, []);
  const handleMapPress = useCallback(
    (pressLongitude: number, pressLatitude: number) => {
      previewRoute({
        id: `pin-${pressLongitude.toFixed(5)}-${pressLatitude.toFixed(5)}`,
        name: uiCopy(useSettingsStore.getState().language).mapPoint,
        latitude: pressLatitude,
        longitude: pressLongitude,
        kind: 'pin',
      });
    },
    [previewRoute],
  );
  const onPlaceGo = useCallback(
    (place: NearbyPlace) => {
      previewRoute({
        id: place.id,
        name: place.name,
        latitude: place.latitude,
        longitude: place.longitude,
        kind: place.kind,
      });
    },
    [previewRoute],
  );
  const onGesture = useCallback((holding: boolean, zoom: number) => {
    touching.current = holding;
    if (holding) {
      zoomRef.current = zoom;
      useSessionStore.getState().setFollow(false);
      if (useSessionStore.getState().driving) {
        useSessionStore.getState().bumpHud();
      }
    }
  }, []);
  const onUserMove = useCallback((zoom: number) => {
    touching.current = false;
    zoomRef.current = zoom;
    movedAt.current = Date.now();
    useSessionStore.getState().setFollow(false);
  }, []);
  const pickWhileDriving = useCallback((picked: RoutePlan) => chooseRoute(picked, true), []);
  const pickPreviewRoute = useCallback((picked: RoutePlan) => chooseRoute(picked, driving), [driving]);
  const togglePicking = useCallback(() => {
    setPlacing(false);
    setPickingOrigin(false);
    setPicking(value => !value);
  }, []);
  const onHere = useCallback(() => {
    setPicking(false);
    setPickingOrigin(false);
    setPlacing(value => !value);
  }, []);
  const chooseOrigin = useCallback(
    (place: Place) => {
      const start = snapPlaceToHouse(place);
      setPickingOrigin(false);
      setOriginOpen(true);
      setOriginTouched(true);
      useSearchHistoryStore.getState().remember(start);
      useSessionStore.getState().setOrigin(start);
      if (target) {
        previewRoute(target);
      }
    },
    [previewRoute, target],
  );
  const clearOrigin = useCallback(() => {
    const had = useSessionStore.getState().origin != null;
    setPickingOrigin(false);
    setOriginOpen(false);
    useSessionStore.getState().setOrigin(null);
    // Only a route that started at point A has to be rebuilt from the car.
    if (had && target) {
      previewRoute(target);
    }
  }, [previewRoute, target]);
  const toggleOriginPicking = useCallback(() => {
    setPlacing(false);
    setPicking(false);
    setPickingOrigin(value => !value);
  }, []);
  const openOrigin = useCallback(() => {
    setOriginTouched(true);
    setOriginOpen(true);
  }, []);
  const swapEnds = useCallback(() => {
    const session = useSessionStore.getState();
    const dest = destinationPlace(target, destinationName);
    if (!dest) {
      return;
    }
    const start = session.origin;
    let nextDest: Place | null = start;
    if (!nextDest) {
      if (session.displayLatitude == null || session.displayLongitude == null) {
        useUiStore.getState().showToast(uiCopy(useSettingsStore.getState().language).locating);
        return;
      }
      nextDest = {
        id: `here-${session.displayLongitude.toFixed(5)}-${session.displayLatitude.toFixed(5)}`,
        name: uiCopy(useSettingsStore.getState().language).originHere,
        latitude: session.displayLatitude,
        longitude: session.displayLongitude,
        kind: 'here',
      };
    }
    // The old destination becomes point A; the old start (A or the car) becomes the destination.
    // Swapping back to "my location" means the live position again, not a frozen point A.
    const backHome = dest.kind === 'here';
    const names = uiCopy(useSettingsStore.getState().language);
    setOriginTouched(true);
    session.setOrigin(backHome ? null : swapName(dest, names.mapPoint, names.originPoint));
    nextDest = swapName(nextDest, names.originPoint, names.mapPoint);
    setOriginOpen(!backHome);
    setPickingOrigin(false);
    previewRoute(nextDest);
  }, [destinationName, previewRoute, target]);
  const originTap = useCallback(
    (pressLongitude: number, pressLatitude: number) => {
      chooseOrigin(
        originFromMap(pressLatitude, pressLongitude, uiCopy(useSettingsStore.getState().language).originPoint),
      );
    },
    [chooseOrigin],
  );
  const placeTap = useCallback(
    (pressLongitude: number, pressLatitude: number) => {
      setPlacing(false);
      placeHere(pressLatitude, pressLongitude);
      const session = useSessionStore.getState();
      if (!session.driving && target && session.route) {
        startTripTo(target)
          .then(result => {
            if (result === 'ok') {
              setFitToken(token => token + 1);
            }
          })
          .catch(() => undefined);
      }
    },
    [target],
  );
  const goToTarget = useCallback(() => {
    if (!target) {
      return;
    }
    Keyboard.dismiss();
    previewRoute(target);
  }, [previewRoute, target]);
  const startSearch = useCallback(() => setSearching(true), []);
  const closeSearch = useCallback(() => setSearching(false), []);
  const closeAlong = useCallback(() => setAlongOpen(false), []);
  const chooseAlong = useCallback(
    (place: Place) => {
      setAlongOpen(false);
      addStop(place);
    },
    [addStop],
  );

  const alongM = route && located ? progressAlong(route.coordinates, shownLat, shownLon) : 0;
  const remainingM = route ? Math.max(0, route.distanceM - alongM) : traveledM;
  const remainingS = route && route.distanceM > 0 ? route.durationS * (remainingM / route.distanceM) : 0;
  const pair = driving && route && located ? nextCues(route, shownLat, shownLon, resolveLanguage(language)) : null;
  const cue = pair?.current ?? null;
  const spoken = cue ? `${cue.title}:${cue.street}:${Math.round(cue.meters / 20)}` : '';
  const routeOffsetM = route && located ? lineOffsetM(route.coordinates, shownLat, shownLon) : null;
  const rawFarFromRoads = offGraph && (routeOffsetM == null || routeOffsetM > 80);
  const farFromRoads = useStableOn(rawFarFromRoads, 2500);
  const jam = driving && located ? jamNotice(snapshot) : null;
  const jamShown = useStableOn(jam != null, 3000);
  const eta = farFromRoads ? offRoadEta(crossTrackM, snapshot?.speedMps ?? 0, snapshot?.hasSpeed === true) : null;
  const limitKmh = driving && located ? speedLimitKmh(shownLat, shownLon, route) : null;
  const cameraM = driving && located ? cameraAheadMeters(shownLat, shownLon, shownHeading) : null;
  const regions = useMapStore(state => state.regions);
  const missingMaps = useMemo(
    () => (route ? missingRegionsAlong(route.coordinates) : []),
    [route, regions],
  );
  const edgeGap = useStableOn(
    Boolean(driving && located && route && coverageGapAhead(shownLat, shownLon, route.coordinates)),
    3500,
  );
  const nightLive = driving && located && isNightAt(shownLat, shownLon);
  if (!alongOpen) {
    nightHold.current = nightLive;
  }
  const nightMap = nightHold.current;
  const nearDest = Boolean(driving && remainingM > 80 && remainingM <= 900);
  useEffect(() => {
    if (!voice) {
      stopManeuverSpeech();
    }
  }, [voice]);
  useEffect(() => {
    if (!driving || !cue || !voice) {
      return;
    }
    speakManeuver(
      cue.meters,
      cue.street ? `${cue.title} · ${cue.street}` : cue.title,
      resolveLanguage(language),
      cue.turn === 'arrive',
    );
  }, [spoken, driving, cue, language, voice]);

  useEffect(() => {
    if (!linkKnown) {
      return;
    }
    if (online) {
      offlineOnce.current = false;
      setOfflineNote(false);
      return;
    }
    if (offlineOnce.current) {
      return;
    }
    offlineOnce.current = true;
    setOfflineNote(true);
    const timer = setTimeout(() => setOfflineNote(false), 4200);
    return () => clearTimeout(timer);
  }, [linkKnown, online]);

  useEffect(() => {
    const slow = !snapshot?.hasSpeed || snapshot.speedMps < 3.2;
    const destLat = useSessionStore.getState().destinationLatitude;
    const destLon = useSessionStore.getState().destinationLongitude;
    const atDest =
      destLat != null && destLon != null
        ? haversineMeters(shownLat, shownLon, destLat, destLon) <= 35
        : remainingM <= 28;
    const timeSinceDepart = departedAt.current > 0 ? Date.now() - departedAt.current : 0;
    const near = Boolean(driving && route && located && atDest && slow && timeSinceDepart >= 15_000);
    const lost = !driving || !route || !located || remainingM > 80 || !slow;
    if (lost) {
      if (arriveHold.current) {
        clearTimeout(arriveHold.current);
        arriveHold.current = null;
      }
      return;
    }
    if (!near || arriveHold.current) {
      return;
    }
    arriveHold.current = setTimeout(() => {
      arriveHold.current = null;
      saveOpenTrip();
      stopManeuverSpeech();
      setDriving(false);
      useSessionStore.getState().setDriving(false);
      setBuildings3d(false);
      setTarget(null);
      setPicking(false);
      useSessionStore.getState().resetRoute();
      clearOpenNav().catch(() => undefined);
      NativeTripSession?.stopNavigation();
    }, 3200);
  }, [driving, located, remainingM, route, snapshot?.hasSpeed, snapshot?.speedMps, shownLat, shownLon]);

  useEffect(() => {
    return () => {
      if (arriveHold.current) {
        clearTimeout(arriveHold.current);
        arriveHold.current = null;
      }
    };
  }, []);

  return (
    <View
      style={[styles.fill, {backgroundColor: colors.background}]}
      onTouchStart={() => {
        if (driving) {
          useSessionStore.getState().bumpHud();
        }
      }}>
      <NaviMap
        latitude={located ? shownLat : 46.4825}
        longitude={located ? shownLon : 30.7233}
        heading={shownHeading}
        speedMps={speedMps}
        follow={follow && located}
        located={located}
        tracking={driving}
        nightMap={nightMap}
        headingUp={headingUp}
        buildings3d={driving && buildings3d}
        fitToken={fitToken}
        gpsAccuracy={trust === 'untrusted' || trust === 'lost' ? null : snapshot?.gpsAccuracy ?? null}
        uncertainty={drActive ? snapshot?.accuracy ?? null : null}
        showUncertainty={drActive}
        route={route}
        alternatives={alternatives}
        onAlternative={pickPreviewRoute}
        zoomRef={zoomRef}
        zoomToken={zoomToken}
        destination={target}
        destinationPin={target?.kind === 'pin'}
        stops={stops}
        origin={driving ? null : origin}
        onMapPress={placing ? placeTap : pickingOrigin ? originTap : picking ? handleMapPress : undefined}
        onPlaceGo={onPlaceGo}
        onGesture={onGesture}
        onUserMove={onUserMove}
      />
      {located ? null : (
        <View style={styles.locating} pointerEvents="none">
          <Text style={[type.body, {color: colors.textSecondary}]}>{copy.locating}</Text>
        </View>
      )}
      {farFromRoads ? (
        <View style={styles.banners}>
          <View style={styles.banner}>
            <Text style={styles.bannerText}>
              {copy.noRoad}
              {eta ? ` · ${eta}` : ''}
            </Text>
          </View>
        </View>
      ) : null}
      {routeMissing ? (
        <View pointerEvents="none" style={styles.routeMissing}>
          <View style={styles.routeMissingCard}>
            <Text style={styles.routeMissingTitle}>{copy.routeMissing}</Text>
            {routeNote && routeNote !== copy.routeMissing && !routeNote.startsWith(copy.routeMissing) ? (
              <Text style={styles.routeMissingNote}>{routeNote}</Text>
            ) : null}
          </View>
        </View>
      ) : null}
      {cue ? (
        <ManeuverBanner
          current={cue}
          after={pair?.after}
          thenWord={copy.thenCue}
          night={nightMap}
        />
      ) : null}
      <StatusIcons
        adapterState={adapterState}
        online={online}
        linkKnown={linkKnown}
        snapshot={snapshot}
        gpsCheck={gpsCheck}
        onSetup={() => openAdapterSetup()}
      />
      {offlineNote && !cue ? (
        <View pointerEvents="none" style={styles.linkBanner}>
          <Text style={styles.linkTitle}>{copy.offline}</Text>
          <Text style={styles.linkBody}>{adapterReady ? copy.offlineObd : copy.offlinePhone}</Text>
        </View>
      ) : null}
      {driving ? null : <HotPlaces />}
      <MapControls
        follow={follow}
        locked={manualLock}
        road={route != null}
        driving={driving}
        buildings3d={buildings3d}
        headingUp={headingUp}
        onBuildings={onBuildings}
        onOverview={onOverview}
        onHeading={onHeading}
        onNorth={onNorth}
        onLock={onLock}
        onHere={onHere}
        placing={placing}
        onAlong={openAlong}
        onFollow={onFollow}
        onZoomIn={onZoomIn}
        onZoomOut={onZoomOut}
      />
      {driving ? <TripReadout limitKmh={limitKmh} night={nightMap} cameraM={cameraM} /> : null}
      {!driving && route ? (
        <RouteNeedBanner
          missing={missingMaps}
          onMaps={() => navigation.navigate('Maps', {need: missingMaps.map(item => item.id)})}
        />
      ) : null}
      {driving && edgeGap ? (
        <View style={styles.edgeBanner} pointerEvents="none">
          <Text style={styles.edgeText}>{copy.mapsEdge}</Text>
        </View>
      ) : null}
      {coachVisible ? (
        <MapCoach
          language={language}
          step={coachStep}
          onStep={setCoachStep}
          onClose={() => {
            const store = useSettingsStore.getState();
            store.setCoachSeen(true);
            store.setMapCoach(false);
            setCoachVisible(false);
            saveSettings(selectPersisted(useSettingsStore.getState())).catch(() => undefined);
          }}
        />
      ) : null}
      {pickingOrigin && !placing ? (
        <Pressable accessibilityRole="button" onPress={() => setPickingOrigin(false)} style={styles.pickHint}>
          <Text style={styles.pickHintText}>{copy.originPlace} ×</Text>
        </Pressable>
      ) : picking && !placing ? (
        <View style={styles.pickHint}>
          <Text style={styles.pickHintText}>{copy.tapMap}</Text>
        </View>
      ) : null}
      {placing ? (
        <Pressable accessibilityRole="button" onPress={() => setPlacing(false)} style={styles.pickHint}>
          <Text style={styles.pickHintText}>{copy.hereHint} ×</Text>
        </Pressable>
      ) : manualHere ? (
        <Pressable accessibilityRole="button" accessibilityLabel={copy.hereBack} onPress={releaseHere} style={styles.pickHint}>
          <Text style={styles.pickHintText}>
            {copy.hereSet} · <Text style={styles.hereBack}>{copy.hereBack}</Text>
          </Text>
        </Pressable>
      ) : null}
      {jam && jamShown ? (
        <JamPill notice={jam} language={resolveLanguage(language)} top={jamPillTop(cue, pair?.after ?? null)} />
      ) : null}
      {route && driving ? (
        <TripPanel
          mode="drive"
          meters={remainingM}
          seconds={remainingS}
          place={destinationName ?? target?.name ?? ''}
          others={alternatives}
          wake={hudWake}
          parkingNear={nearDest}
          onAlong={openAlong}
          onPick={pickWhileDriving}
          onEnd={cancelTrip}
        />
      ) : (
        <BottomSheet aboveTabs lift={searching ? 0 : keyboard}>
          {locked ? <Text style={[styles.lockNote, {color: colors.textSecondary}]}>{copy.parked}</Text> : null}
          {showOrigin ? (
            <DestinationBar
              kind="origin"
              navigating={false}
              picking={pickingOrigin}
              target={origin}
              onPickToggle={toggleOriginPicking}
              onTarget={chooseOrigin}
              onClearTarget={clearOrigin}
              onGo={noop}
              onStop={cancelTrip}
              onFocus={startSearch}
              onSearchClose={closeSearch}
            />
          ) : (
            <OriginChip onPress={openOrigin} onSwap={target ? swapEnds : undefined} />
          )}
          {showOrigin && target ? (
            <View style={styles.swapRow}>
              <SwapButton onPress={swapEnds} />
            </View>
          ) : null}
          {route ? (
            <TripPanel
              key={previewKey}
              mode="preview"
              meters={route.distanceM}
              seconds={route.durationS}
              place={destinationName ?? target?.name ?? copy.mapPoint}
              roads={roadSummary(route, copy.streets)}
              best={route.durationS <= fastestSeconds(route, alternatives)}
              autoGo={origin == null && !originTouched}
              note={origin ? copy.originDrive : undefined}
              onGo={depart}
              onCancel={cancelTrip}
            />
          ) : (
            <DestinationBar
              navigating={false}
              picking={picking}
              target={target}
              onPickToggle={togglePicking}
              onTarget={previewRoute}
              onClearTarget={() => setTarget(null)}
              onGo={goToTarget}
              onStop={cancelTrip}
              onFocus={startSearch}
              onSearchClose={closeSearch}
            />
          )}
        </BottomSheet>
      )}
      {route && driving && located ? (
        <AlongSheet
          open={alongOpen}
          route={route}
          here={{latitude: shownLat, longitude: shownLon}}
          nearDest={nearDest}
          onClose={closeAlong}
          onChoose={chooseAlong}
        />
      ) : null}
    </View>
  );
}

function noop() {}

/** A map point keeps its generic label on its new role: «Точка А» does not become the destination's name. */
export function swapName(place: Place, from: string, to: string): Place {
  return place.name === from ? {...place, name: to} : place;
}

function destinationPlace(target: Place | null, name: string | null): Place | null {
  const session = useSessionStore.getState();
  const latitude = target?.latitude ?? session.destinationLatitude;
  const longitude = target?.longitude ?? session.destinationLongitude;
  if (latitude == null || longitude == null) {
    return null;
  }
  return {
    id: target?.id ?? `dest-${longitude.toFixed(5)}-${latitude.toFixed(5)}`,
    name: target?.name ?? name ?? '',
    latitude,
    longitude,
    kind: target?.kind ?? 'place',
    detail: target?.detail,
  };
}

const styles = StyleSheet.create({
  fill: {flex: 1},
  locating: {position: 'absolute', top: '42%', left: 24, right: 24, alignItems: 'center', zIndex: 5},
  linkBanner: {
    position: 'absolute',
    top: 54,
    left: 16,
    right: 78,
    zIndex: 6,
    backgroundColor: '#1C1430',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 2,
  },
  linkTitle: {...type.bodyStrong, color: '#FFFFFF'},
  linkBody: {...type.caption, color: '#F3F0FA'},
  banners: {position: 'absolute', left: 12, right: 72, top: 118, gap: 8},
  banner: {
    alignSelf: 'flex-start',
    backgroundColor: '#FBFAFE',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  bannerText: {...type.caption, color: '#1C1430', fontWeight: '700'},
  routeMissing: {
    position: 'absolute',
    left: 28,
    right: 28,
    top: '36%',
    alignItems: 'center',
  },
  routeMissingCard: {
    backgroundColor: '#F8EBD4',
    borderRadius: 18,
    paddingHorizontal: 18,
    paddingVertical: 14,
    gap: 6,
    maxWidth: 320,
  },
  routeMissingTitle: {...type.bodyStrong, color: '#1C1430', textAlign: 'center'},
  routeMissingNote: {...type.caption, color: '#1C1430', textAlign: 'center'},
  lockNote: {...type.caption},
  swapRow: {flexDirection: 'row', justifyContent: 'flex-end', marginVertical: -4},
  pickHint: {
    position: 'absolute',
    top: 116,
    alignSelf: 'center',
    // Narrow enough to stay clear of the round map buttons on both sides; long text wraps.
    maxWidth: '58%',
    backgroundColor: '#1C1430',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  pickHintText: {color: '#FFFFFF', fontWeight: '700', fontSize: 13, lineHeight: 17, textAlign: 'center'},
  hereBack: {color: '#B9A6FF', textDecorationLine: 'underline'},
  edgeBanner: {
    position: 'absolute',
    left: 16,
    right: 88,
    top: 118,
    zIndex: 6,
    backgroundColor: '#1C1430',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  edgeText: {...type.caption, color: '#FFFFFF', fontWeight: '700'},
});

function roadSummary(route: RoutePlan, generic: string): string {
  const names: string[] = [];
  for (const step of route.steps) {
    const name = streetFromInstruction(step.name).trim();
    if (!name || name === generic || names[names.length - 1] === name) {
      continue;
    }
    names.push(name);
    if (names.length === 3) {
      break;
    }
  }
  return names.join(', ');
}

function fastestSeconds(route: RoutePlan, alternatives: RoutePlan[]): number {
  return alternatives.reduce((min, item) => Math.min(min, item.durationS), route.durationS);
}

function chooseRoute(next: RoutePlan, keepFollow: boolean): void {
  const session = useSessionStore.getState();
  const previous = session.route;
  const rest = session.alternatives.filter(item => !samePlan(item, next));
  if (previous && !samePlan(previous, next)) {
    rest.unshift(previous);
  }
  session.setAlternatives(rest);
  if (!keepFollow) {
    session.setFollow(false);
  }
  const end = next.coordinates[next.coordinates.length - 1];
  session.setRoute(next, session.destinationName ?? '', {
    latitude: session.destinationLatitude ?? end?.[1] ?? 0,
    longitude: session.destinationLongitude ?? end?.[0] ?? 0,
  });
}

function samePlan(left: RoutePlan, right: RoutePlan): boolean {
  return left.distanceM === right.distanceM && left.coordinates.length === right.coordinates.length;
}

/** Just under the turn banner, whose height depends on lanes and the next-turn line. */
function jamPillTop(cue: ManeuverCue | null, after: ManeuverCue | null): number {
  if (!cue) {
    return 54;
  }
  const lanes = cue.lanes.length > 1 ? 36 : 0;
  const next = after && after.turn !== 'arrive' ? 40 : 0;
  return 54 + 78 + lanes + next;
}

function useStableOn(active: boolean, holdMs: number): boolean {
  const [on, setOn] = useState(false);
  const since = useRef<number | null>(null);
  useEffect(() => {
    if (active) {
      if (since.current == null) {
        since.current = Date.now();
      }
      const wait = holdMs - (Date.now() - since.current);
      if (wait <= 0) {
        setOn(true);
        return;
      }
      const timer = setTimeout(() => setOn(true), wait);
      return () => clearTimeout(timer);
    }
    since.current = null;
    setOn(false);
  }, [active, holdMs]);
  return on;
}
