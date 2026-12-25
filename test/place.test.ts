import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anchorOf, parsePlace, PLACE_TTL_MS, scrollFor, type Place } from '../src/panel/place.ts';

const place: Place = { projectId: 'p', directory: '/p', x: 0, y: 1200, anchor: { id: 'b', top: -20 }, at: 1_000 };

test('a stored place is read back while it is fresh', () => {
  assert.deepEqual(parsePlace(JSON.parse(JSON.stringify(place)), 2_000), place);
  assert.deepEqual(parsePlace({ ...place, directory: null, anchor: null }, 2_000), { ...place, directory: null, anchor: null });
});

test('an old place, one from the future and a malformed one are dropped', () => {
  assert.equal(parsePlace(place, place.at + PLACE_TTL_MS + 1), null);
  assert.equal(parsePlace(place, place.at - 1), null);
  for (const raw of [undefined, null, 'x', [], {}, { ...place, projectId: '' }, { ...place, y: -1 }, { ...place, y: Number.NaN }, { ...place, x: '0' }]) {
    assert.equal(parsePlace(raw, 2_000), null);
  }
  assert.equal(parsePlace({ ...place, anchor: { id: 3, top: 0 } }, 2_000)?.anchor, null);
});

test('the anchor is the first card still in view, with its offset from the top', () => {
  const cards = [
    { id: 'a', top: -200, bottom: -100 },
    { id: 'b', top: -20, bottom: 80 },
    { id: 'c', top: 90, bottom: 190 },
  ];
  assert.deepEqual(anchorOf(cards), { id: 'b', top: -20 });
  assert.equal(anchorOf([cards[0]!]), null);
});

test('the board scrolls so the anchor card is where it was, also when cards above it changed', () => {
  // The card is now 300 px down a page scrolled to 0: 320 puts it back at -20.
  assert.equal(scrollFor(place, 0, (id) => (id === 'b' ? 300 : null)), 320);
  assert.equal(scrollFor(place, 320, () => -20), 320);
});

test('without the anchor card the plain scroll position is used', () => {
  assert.equal(scrollFor(place, 0, () => null), 1200);
  assert.equal(scrollFor({ ...place, anchor: null }, 0, () => 5), 1200);
});
