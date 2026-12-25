// The button that closes a sheet (detail, Add task, Settings). An icon-only ×, except on a phone:
// there the sheet covers the whole Board under the host's own back arrow, which leaves the extension
// for the chat, so the way back to the Board is a labelled button on the left (styles.ts places it).
// The kit's button has no icon-only form, so the mounted <button> gets its accessible name and
// tooltip here; the kit's repaint leaves them alone.
import { mountButton } from '@openchamber/sdk/ui';

const onPhone = (): boolean => document.documentElement.getAttribute('data-device-form-factor') === 'phone';

export const mountCloseButton = (slot: Element, onClick: () => void): (() => void) => {
  const phone = onPhone();
  const handle = mountButton(slot, { label: phone ? '← Board' : '×', variant: 'ghost', size: 'sm', onClick });
  slot.classList.toggle('kb-sheet-back', phone);
  const button = slot.querySelector('button');
  if (button !== null) {
    const name = phone ? 'Back to the board' : 'Close';
    button.setAttribute('aria-label', name);
    button.title = name;
    if (!phone) button.classList.add('kb-icon-close');
  }
  return handle.dispose;
};
