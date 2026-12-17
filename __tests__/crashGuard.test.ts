const mockStored: {value: string | null} = {value: null};
jest.mock('@react-native-async-storage/async-storage', () => ({
  setItem: jest.fn(() => Promise.resolve()),
  getItem: jest.fn(async () => mockStored.value),
}));

import {guarded, installCrashGuard, lastErrorNote} from '../src/services/errors/crashGuard';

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

  test('a bug report carries the last caught error, and nothing when there was none', async () => {
    mockStored.value = null;
    await expect(lastErrorNote()).resolves.toBe('');
    mockStored.value = JSON.stringify({
      at: Date.UTC(2026, 11, 17, 15, 40),
      where: 'render',
      message: 'Error: `id` cannot be changed',
      stack: 'at Marker\nat NaviMap',
    });
    const note = await lastErrorNote();
    expect(note).toContain('last error (render, 2026-12-17T15:40:00.000Z)');
    expect(note).toContain('`id` cannot be changed');
    expect(note).toContain('at Marker');
  });
});
