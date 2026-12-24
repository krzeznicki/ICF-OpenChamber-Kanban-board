import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyDevice, DEVICE_VARS, keepPopupThroughKeyboard, pointerCanDrag } from '../src/panel/device.ts';

const fakeRoot = () => {
  const attrs = new Map<string, string>();
  const vars = new Map<string, string>();
  return {
    attrs,
    vars,
    setAttribute: (n: string, v: string) => void attrs.set(n, v),
    removeAttribute: (n: string) => void attrs.delete(n),
    style: {
      setProperty: (n: string, v: string) => void vars.set(n, v),
      removeProperty: (n: string) => {
        const v = vars.get(n) ?? '';
        vars.delete(n);
        return v;
      },
    },
  };
};

const phone = { formFactor: 'phone', pointer: 'coarse', insets: { top: 47, right: 0, bottom: 34, left: 0 }, keyboard: 0 };

test('a phone device sets the form factor, pointer and insets', () => {
  const root = fakeRoot();
  applyDevice(root, phone);
  assert.equal(root.attrs.get('data-device-form-factor'), 'phone');
  assert.equal(root.attrs.get('data-device-pointer'), 'coarse');
  assert.equal(root.vars.get(DEVICE_VARS.top), '47px');
  assert.equal(root.vars.get(DEVICE_VARS.bottom), '34px');
  assert.equal(root.vars.get(DEVICE_VARS.keyboard), '0px');
});

test('applying twice gives the same result, and a keyboard update replaces the old height', () => {
  const root = fakeRoot();
  applyDevice(root, phone);
  applyDevice(root, phone);
  assert.equal(root.attrs.size, 2);
  applyDevice(root, { ...phone, keyboard: 300 });
  assert.equal(root.vars.get(DEVICE_VARS.keyboard), '300px');
});

test('a missing device (older host, desktop) removes every hook', () => {
  const root = fakeRoot();
  applyDevice(root, phone);
  applyDevice(root, undefined);
  assert.equal(root.attrs.size, 0);
  assert.equal(root.vars.size, 0);
});

test('unknown values and implausible numbers are dropped, not guessed', () => {
  const root = fakeRoot();
  applyDevice(root, { formFactor: 'watch', pointer: 'fine', insets: { top: -1, right: Number.NaN, bottom: 5000, left: 3 }, keyboard: 'x' });
  assert.equal(root.attrs.has('data-device-form-factor'), false);
  assert.equal(root.attrs.get('data-device-pointer'), 'fine');
  assert.deepEqual([...root.vars.entries()], [[DEVICE_VARS.left, '3px']]);
});

test('a finger never starts a drag; a mouse and a pen do', () => {
  assert.equal(pointerCanDrag('touch'), false);
  assert.equal(pointerCanDrag('mouse'), true);
  assert.equal(pointerCanDrag('pen'), true);
});

// The on-screen keyboard opening resizes and scrolls the frame; the kit's popup closes on both.
const fakeWindow = () => {
  const listeners: { type: string; fn: (e: unknown) => void }[] = [];
  return {
    listeners,
    addEventListener: (type: string, fn: (e: never) => void, _capture: boolean) => void listeners.push({ type, fn: fn as (e: unknown) => void }),
    /** Runs the listeners in order, as the browser does; true when one that came later still ran. */
    fire: (type: string, target: unknown = null): boolean => {
      let stopped = false;
      let reachedKit = false;
      const event = { target, stopImmediatePropagation: () => void (stopped = true) };
      for (const l of [...listeners, { type, fn: () => void (reachedKit = true) }]) {
        if (l.type === type && !stopped) l.fn(event);
      }
      return reachedKit;
    },
  };
};
const field = (inPopup: boolean) => ({ tagName: 'INPUT', closest: (sel: string) => (inPopup && sel === '.oc-sdk-popup' ? {} : null) });

test('a popup search field keeps its popup open through the keyboard resize and scroll on touch', () => {
  const win = fakeWindow();
  keepPopupThroughKeyboard(win, { touch: () => true, focused: () => field(true) });
  assert.equal(win.fire('resize'), false);
  assert.equal(win.fire('scroll'), false);
});

test('resize and scroll still close a popup with a mouse, or when no popup field has focus', () => {
  const mouse = fakeWindow();
  keepPopupThroughKeyboard(mouse, { touch: () => false, focused: () => field(true) });
  assert.equal(mouse.fire('resize'), true);
  assert.equal(mouse.fire('scroll'), true);
  for (const focused of [field(false), { tagName: 'BUTTON', closest: () => ({}) }, null]) {
    const win = fakeWindow();
    keepPopupThroughKeyboard(win, { touch: () => true, focused: () => focused });
    assert.equal(win.fire('resize'), true);
    assert.equal(win.fire('scroll'), true);
  }
});
