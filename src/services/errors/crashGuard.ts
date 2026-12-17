import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * In a release build React Native turns any uncaught JS exception into RCTFatal, which aborts
 * the app: the driver loses the map mid-route. A navigator must keep running, so in release an
 * uncaught error is reported as a soft exception and the last one is kept for diagnostics.
 * Render errors are caught by AppErrorBoundary, which remounts the screens.
 */
export const LAST_ERROR_KEY = 'neiv.last-js-error.v1';

type Handler = (error: unknown, isFatal?: boolean) => void;
type ErrorUtilsShape = {getGlobalHandler(): Handler; setGlobalHandler(handler: Handler): void};

let installed = false;
let lastSavedAt = 0;

export function describeError(error: unknown): {message: string; stack: string} {
  if (error instanceof Error) {
    return {message: `${error.name}: ${error.message}`, stack: String(error.stack ?? '').slice(0, 4000)};
  }
  return {message: String(error), stack: ''};
}

export function rememberError(error: unknown, where: string): void {
  const now = Date.now();
  // A broken handler can throw at 10 Hz; one write every few seconds is enough to diagnose it.
  if (now - lastSavedAt < 5000) {
    return;
  }
  lastSavedAt = now;
  try {
    const {message, stack} = describeError(error);
    AsyncStorage.setItem(LAST_ERROR_KEY, JSON.stringify({at: now, where, message, stack})).catch(() => undefined);
  } catch {
    // Diagnostics must never become the crash.
  }
}

/**
 * The last caught JS error as a few lines for a bug report, or '' when there was none.
 * Freezes and screen remounts on a phone leave nothing else behind to diagnose them.
 */
export async function lastErrorNote(): Promise<string> {
  const raw = await AsyncStorage.getItem(LAST_ERROR_KEY);
  if (!raw) {
    return '';
  }
  const saved = JSON.parse(raw) as {at?: number; where?: string; message?: string; stack?: string};
  const when = saved.at ? new Date(saved.at).toISOString() : '?';
  const top = String(saved.stack ?? '')
    .split('\n')
    .slice(0, 6)
    .join('\n');
  return `\n\n--- last error (${saved.where ?? '?'}, ${when}) ---\n${saved.message ?? ''}\n${top}`.slice(0, 1500);
}

export function installCrashGuard(isDev: boolean): void {
  const utils = (globalThis as {ErrorUtils?: ErrorUtilsShape}).ErrorUtils;
  if (installed || !utils) {
    return;
  }
  installed = true;
  const original = utils.getGlobalHandler();
  utils.setGlobalHandler((error, isFatal) => {
    rememberError(error, isFatal ? 'fatal' : 'soft');
    if (isDev) {
      original(error, isFatal);
      return;
    }
    try {
      original(error, false);
    } catch {
      // Reporting failed; the app keeps running either way.
    }
  });
}

/** Wraps a native event handler so one bad sample cannot reach the global handler at 10 Hz. */
export function guarded<T>(where: string, handler: (event: T) => void): (event: T) => void {
  return event => {
    try {
      handler(event);
    } catch (error) {
      rememberError(error, where);
      if (__DEV__) {
        console.warn(`[${where}]`, error);
      }
    }
  };
}
