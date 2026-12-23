/*
 * Keyboard and screen-reader behaviour shared by every dialog in the app: focus moves into a dialog
 * when it opens, stays inside while it is open, Escape closes it, and focus goes back afterwards.
 */
const FOCUSABLE = 'button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])';

const topDialog = () => [...document.querySelectorAll<HTMLElement>('.modal-back [role="dialog"], .modal-back .modal')].pop() ?? null;

export function installDialogs(): () => void {
  const opened: Array<{ el: HTMLElement; before: HTMLElement | null }> = [];
  let last: HTMLElement | null = null; // focused before the newest dialog
  const onFocus = (e: FocusEvent) => {
    const el = e.target as HTMLElement;
    if (!el.closest?.('.modal-back')) last = el;
  };
  const check = () => {
    for (let i = opened.length - 1; i >= 0; i--) {
      if (opened[i].el.isConnected) continue;
      const [{ before }] = opened.splice(i, 1);
      if (!topDialog() && before?.isConnected && (document.activeElement === document.body || !document.activeElement)) before.focus();
    }
    const el = topDialog();
    if (!el || opened.some((o) => o.el === el)) return;
    opened.push({ el, before: last });
    el.setAttribute('aria-modal', 'true');
    if (el.contains(document.activeElement)) return;
    if (!el.hasAttribute('tabindex')) el.tabIndex = -1;
    el.focus({ preventScroll: true });
  };
  const onKey = (e: KeyboardEvent) => {
    const el = topDialog();
    if (!el) return;
    if (e.key === 'Escape') {
      // A click on the backdrop closes every dialog that may be closed.
      const back = el.closest<HTMLElement>('.modal-back');
      if (!back || e.defaultPrevented) return;
      e.stopImmediatePropagation();
      back.click();
    } else if (e.key === 'Tab') {
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      if (!items.length) return e.preventDefault();
      const first = items[0];
      const end = items[items.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === el || !el.contains(at))) {
        e.preventDefault();
        end.focus();
      } else if (!e.shiftKey && (at === end || !el.contains(at))) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  const seen = new MutationObserver(check);
  seen.observe(document.body, { childList: true, subtree: true });
  document.addEventListener('focusin', onFocus);
  window.addEventListener('keydown', onKey, true);
  return () => {
    seen.disconnect();
    document.removeEventListener('focusin', onFocus);
    window.removeEventListener('keydown', onKey, true);
  };
}
