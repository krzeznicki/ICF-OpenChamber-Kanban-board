import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyDevice, DEVICE_VARS, pointerCanDrag } from '../src/panel/device.ts';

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
