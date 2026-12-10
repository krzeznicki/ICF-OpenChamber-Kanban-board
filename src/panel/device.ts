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
