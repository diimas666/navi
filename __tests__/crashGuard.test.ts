jest.mock('@react-native-async-storage/async-storage', () => ({
  setItem: jest.fn(() => Promise.resolve()),
}));

import {guarded, installCrashGuard} from '../src/services/errors/crashGuard';

describe('crash guard', () => {
  test('a throwing native event handler does not escape', () => {
    const handler = guarded<number>('test', value => {
      if (value > 1) {
        throw new TypeError('boom');
      }
    });
    expect(() => handler(1)).not.toThrow();
    expect(() => handler(2)).not.toThrow();
  });

  test('release build reports an uncaught error as soft, never fatal', () => {
    const calls: Array<boolean | undefined> = [];
    let current: (error: unknown, isFatal?: boolean) => void = (_error, isFatal) => calls.push(isFatal);
    (globalThis as any).ErrorUtils = {
      getGlobalHandler: () => current,
      setGlobalHandler: (next: typeof current) => {
        current = next;
      },
    };
    installCrashGuard(false);
    current(new Error('fatal in a timer'), true);
    expect(calls).toEqual([false]);
  });
});
