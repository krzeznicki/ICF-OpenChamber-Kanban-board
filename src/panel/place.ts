// Where the user was on the Board, for the phone and iPad. The host's own back arrow (and Android's
// back button) closes the whole page without asking the frame, also while a task covers the Board,
// and the next opening is a new frame. The place is stored as the user scrolls and taken once by a
// frame opened soon after. Pure: the DOM side is ui/placeKeeper.ts.

/** The card at the top of the view and how far from the view's top it was, in px. */
export type Anchor = { id: string; top: number };
export type Place = {
  projectId: string;
  /** The host's directory at the time: a board opened from another chat follows that chat instead. */
  directory: string | null;
  x: number;
  y: number;
  /** Cards above it may change height or leave meanwhile, so the card counts before `y`. */
  anchor: Anchor | null;
  at: number;
};

/** An older place is not "where I just was" any more: the board opens from the top. */
export const PLACE_TTL_MS = 30 * 60_000;

const offset = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** The stored place, or null when it is malformed or too old. */
export const parsePlace = (raw: unknown, now: number): Place | null => {
  if (typeof raw !== 'object' || raw === null) return null;
  const { projectId, directory, x, y, anchor, at } = raw as Record<string, unknown>;
  if (typeof projectId !== 'string' || projectId === '' || !offset(x) || !offset(y) || !offset(at)) return null;
  if (at > now || now - at > PLACE_TTL_MS) return null;
  const a = (typeof anchor === 'object' && anchor !== null ? anchor : {}) as Record<string, unknown>;
  return {
    projectId,
    directory: typeof directory === 'string' ? directory : null,
    x,
    y,
    anchor: typeof a.id === 'string' && typeof a.top === 'number' && Number.isFinite(a.top) ? { id: a.id, top: a.top } : null,
    at,
  };
};

/** The first card not scrolled out above the view (positions relative to the view's top). */
export const anchorOf = (cards: Iterable<{ id: string; top: number; bottom: number }>): Anchor | null => {
  for (const c of cards) if (c.bottom > 0) return { id: c.id, top: c.top };
  return null;
};

/** The scroll position that shows `place`: its card where it was, else the same distance from the top. */
export const scrollFor = (place: Place, scrollY: number, topOf: (id: string) => number | null): number => {
  const top = place.anchor === null ? null : topOf(place.anchor.id);
  return top === null || place.anchor === null ? place.y : Math.max(0, scrollY + top - place.anchor.top);
};
