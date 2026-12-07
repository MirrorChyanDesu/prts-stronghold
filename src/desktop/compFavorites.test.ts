import test from 'node:test';
import assert from 'node:assert/strict';
import {
  loadFavoriteCompIds,
  saveFavoriteCompIds,
  setFavoriteCompId,
  toggleFavoriteCompId,
} from './compFavorites';

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

test('setFavoriteCompId idempotently sets active=true with deduplicated prepend and active=false with complete removal', () => {
  const store = createMemoryStorage();
  saveFavoriteCompIds(['comp-a', 'comp-b'], store);

  // Adding a non-existing compId prepends it
  assert.deepEqual(setFavoriteCompId('comp-c', true, store), ['comp-c', 'comp-a', 'comp-b']);
  assert.deepEqual(loadFavoriteCompIds(store), ['comp-c', 'comp-a', 'comp-b']);

  // Setting active=true on an already-existing compId deduplicates and prepends without duplicating
  assert.deepEqual(setFavoriteCompId('comp-b', true, store), ['comp-b', 'comp-c', 'comp-a']);
  assert.deepEqual(setFavoriteCompId('comp-b', true, store), ['comp-b', 'comp-c', 'comp-a']);
  assert.deepEqual(loadFavoriteCompIds(store), ['comp-b', 'comp-c', 'comp-a']);

  // Setting active=false removes existing item cleanly
  assert.deepEqual(setFavoriteCompId('comp-c', false, store), ['comp-b', 'comp-a']);
  assert.deepEqual(loadFavoriteCompIds(store), ['comp-b', 'comp-a']);

  // Setting active=false on a non-existing item is idempotent
  assert.deepEqual(setFavoriteCompId('comp-c', false, store), ['comp-b', 'comp-a']);
  assert.deepEqual(setFavoriteCompId('comp-missing', false, store), ['comp-b', 'comp-a']);
  assert.deepEqual(loadFavoriteCompIds(store), ['comp-b', 'comp-a']);
});

test('toggleFavoriteCompId remains compatible with legacy toggle callers', () => {
  const store = createMemoryStorage();
  assert.deepEqual(toggleFavoriteCompId('comp-x', store), ['comp-x']);
  assert.deepEqual(toggleFavoriteCompId('comp-x', store), []);
});
