// Keeps the Board's scroll position across frames on a touch device (place.ts says why): stored a
// moment after every scroll, since the host removes the frame without notice, and applied after the
// first draws of a new frame. The cards' heights still change then (summaries, sessions), so it is
// applied again on each draw until the user touches the page or SETTLE_MS pass.
import { anchorOf, scrollFor, type Place } from '../place.ts';

const SAVE_MS = 200;
const SETTLE_MS = 3_000;

export type PlaceKeeper = {
  /** Call after every draw of the Board's cards. */
  drawn: () => void;
  /** The place a previous frame left; applied from the next draw of its project on. */
  restore: (place: Place) => void;
};

export const createPlaceKeeper = (
  columns: HTMLElement,
  deps: {
    /** The shown project and directory, or null while the Board has no cards to keep a place in. */
    where: () => { projectId: string; directory: string | null } | null;
    save: (place: Place) => void;
  },
): PlaceKeeper => {
  let target: Place | null = null;
  let settle: ReturnType<typeof setTimeout> | null = null;
  let saving: ReturnType<typeof setTimeout> | null = null;

  const stop = (): void => {
    target = null;
  };
  for (const type of ['pointerdown', 'touchstart', 'wheel', 'keydown']) window.addEventListener(type, stop, { capture: true, passive: true });

  const store = (): void => {
    saving = null;
    const where = deps.where();
    if (where === null || target !== null) return;
    const cards = [...columns.querySelectorAll<HTMLElement>('.kb-card')].map((el) => {
      const { top, bottom } = el.getBoundingClientRect();
      return { id: el.dataset.taskId ?? '', top, bottom };
    });
    deps.save({ ...where, x: Math.max(0, columns.scrollLeft), y: Math.max(0, window.scrollY), anchor: anchorOf(cards), at: Date.now() });
  };
  const onScroll = (): void => {
    if (saving !== null) clearTimeout(saving);
    saving = setTimeout(store, SAVE_MS);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  columns.addEventListener('scroll', onScroll, { passive: true });

  return {
    restore: (place) => {
      target = place;
    },
    drawn: () => {
      const where = deps.where();
      if (target === null || where === null) return;
      if (where.projectId !== target.projectId) return stop();
      settle ??= setTimeout(stop, SETTLE_MS);
      columns.scrollLeft = target.x;
      const y = scrollFor(target, window.scrollY, (id) =>
        columns.querySelector(`.kb-card[data-task-id="${CSS.escape(id)}"]`)?.getBoundingClientRect().top ?? null,
      );
      window.scrollTo(0, y);
    },
  };
};
