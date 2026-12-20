import test from 'node:test';
import assert from 'node:assert/strict';
import { loadV2AccessPin, saveV2AccessPin } from './storage.ts';

type Globals = { window?: unknown; localStorage?: unknown };

function setup(hash: string) {
  const store = new Map<string, string>();
  const writes: string[] = [];
  const replaceCalls: unknown[][] = [];
  const g = globalThis as unknown as Globals;
  const prev = {
    hasWindow: 'window' in g,
    window: g.window,
    hasLocalStorage: 'localStorage' in g,
    localStorage: g.localStorage,
  };
  g.localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      writes.push(k);
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
  g.window = {
    location: { hash, pathname: '/app', search: '?x=1' },
    history: { replaceState: (...args: unknown[]) => replaceCalls.push(args) },
  };
  const restore = () => {
    if (prev.hasWindow) g.window = prev.window;
    else delete g.window;
    if (prev.hasLocalStorage) g.localStorage = prev.localStorage;
    else delete g.localStorage;
  };
  return { store, writes, replaceCalls, restore };
}

test('loadV2AccessPin ignores #pin= hash, never persists it, and strips it from the URL', () => {
  const env = setup('#pin=abc');
  try {
    assert.equal(loadV2AccessPin(), '');
    assert.equal(env.writes.length, 0);
    assert.equal(env.store.size, 0);
    assert.equal(env.replaceCalls.length, 1);
    assert.deepEqual(env.replaceCalls[0], [null, '', '/app?x=1']);
  } finally {
    env.restore();
  }
});

test('loadV2AccessPin keeps the previously saved key when a #pin= hash is present', () => {
  const env = setup('#pin=attacker');
  try {
    env.store.set('speakflow_v2_access_pin_v1', 'saved-key');
    assert.equal(loadV2AccessPin(), 'saved-key');
    assert.equal(env.writes.length, 0);
    assert.equal(env.store.get('speakflow_v2_access_pin_v1'), 'saved-key');
    assert.equal(env.replaceCalls.length, 1);
  } finally {
    env.restore();
  }
});

test('loadV2AccessPin returns the saved key when there is no hash', () => {
  const env = setup('');
  try {
    env.store.set('speakflow_v2_access_pin_v1', ' saved-key ');
    assert.equal(loadV2AccessPin(), 'saved-key');
    assert.equal(env.replaceCalls.length, 0);
  } finally {
    env.restore();
  }
});

test('saveV2AccessPin then loadV2AccessPin round-trips', () => {
  const env = setup('');
  try {
    saveV2AccessPin('  my-key  ');
    assert.equal(loadV2AccessPin(), 'my-key');
  } finally {
    env.restore();
  }
});
