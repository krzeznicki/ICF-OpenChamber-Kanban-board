// Phone and iPad presentation hooks. OpenChamber 2.7.1+ sends `ctx.device` with every ready
// (again on rotation and when the on-screen keyboard opens). This turns it into attributes and
// CSS variables on <html> that styles.ts reads: data-device-form-factor (phone/tablet/desktop),
// data-device-pointer (coarse/fine) and --kb-safe-top/right/bottom/left and --kb-keyboard in px.
// An absent device or a malformed value removes that hook, so the plain responsive CSS applies.
// Presentation only: nothing here changes what the board loads or does.

const FORM_FACTORS = ['phone', 'tablet', 'desktop'] as const;
const POINTERS = ['coarse', 'fine'] as const;
const MAX_PX = 4096;

export const DEVICE_VARS = {
  top: '--kb-safe-top',
  right: '--kb-safe-right',
  bottom: '--kb-safe-bottom',
  left: '--kb-safe-left',
  keyboard: '--kb-keyboard',
} as const;

type Root = {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  style: { setProperty(name: string, value: string): void; removeProperty(name: string): string };
};

const px = (value: unknown): string | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_PX ? `${value}px` : null;

const pick = <T extends string>(allowed: readonly T[], value: unknown): T | null =>
  typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : null;

/** Write (or clear) the device hooks on the root element. Idempotent. */
export const applyDevice = (root: Root, device: unknown): void => {
  const d = typeof device === 'object' && device !== null ? (device as Record<string, unknown>) : {};
  const attr = (name: string, value: string | null): void => {
    if (value === null) root.removeAttribute(name);
    else root.setAttribute(name, value);
  };
  attr('data-device-form-factor', pick(FORM_FACTORS, d.formFactor));
  attr('data-device-pointer', pick(POINTERS, d.pointer));
  const insets = typeof d.insets === 'object' && d.insets !== null ? (d.insets as Record<string, unknown>) : {};
  const vars: [string, string | null][] = [
    [DEVICE_VARS.top, px(insets.top)],
    [DEVICE_VARS.right, px(insets.right)],
    [DEVICE_VARS.bottom, px(insets.bottom)],
    [DEVICE_VARS.left, px(insets.left)],
    [DEVICE_VARS.keyboard, px(d.keyboard)],
  ];
  for (const [name, value] of vars) {
    if (value === null) root.style.removeProperty(name);
    else root.style.setProperty(name, value);
  }
};

/**
 * Whether a press may start a drag: a finger never does (it scrolls the board and a tap opens the
 * card, where State and Move to change the column), a mouse or pen does.
 */
export const pointerCanDrag = (pointerType: string): boolean => pointerType !== 'touch';

type Focused = { tagName: string; closest(selector: string): unknown } | null;
type KeyboardEvent = { stopImmediatePropagation(): void };
type Win = { addEventListener(type: string, listener: (event: KeyboardEvent) => void, capture: boolean): void };

/**
 * The kit's popup (a select's list, a menu) closes on every window resize and on any scroll outside
 * it. On a phone, focusing the popup's own search field raises the on-screen keyboard, which
 * resizes and scrolls the frame, so the list vanished the moment it opened. While a text field
 * inside a popup has focus on a touch device, those two events stop here, before the kit's
 * listeners: call this once, before the first popup opens, so these listeners run first. A press
 * outside still closes the popup, and so does a resize or scroll with a mouse.
 */
export const keepPopupThroughKeyboard = (win: Win, deps: { touch: () => boolean; focused: () => Focused }): void => {
  const guard = (event: KeyboardEvent): void => {
    const el = deps.focused();
    if (el === null || (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA')) return;
    if (el.closest('.oc-sdk-popup') === null || !deps.touch()) return;
    event.stopImmediatePropagation();
  };
  win.addEventListener('resize', guard, true);
  win.addEventListener('scroll', guard, true);
};
