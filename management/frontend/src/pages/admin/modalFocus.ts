import { useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent } from 'react';

const focusSelector = 'a[href],button,input,select,textarea,[tabindex],[contenteditable="true"]';

function isAvailable(element: HTMLElement | undefined): element is HTMLElement {
  if (!element?.isConnected || !element.getClientRects().length || element.matches(':disabled,[aria-disabled="true"]')) return false;
  const style = window.getComputedStyle(element);
  return style.visibility !== 'hidden' && style.visibility !== 'collapse';
}

function tabStops(dialog: HTMLElement) {
  return Array.from(dialog.querySelectorAll<HTMLElement>(focusSelector))
    .filter(element => element.tabIndex >= 0 && isAvailable(element))
    .sort((left, right) => (left.tabIndex || Number.MAX_SAFE_INTEGER) - (right.tabIndex || Number.MAX_SAFE_INTEGER));
}

export function modalDialog(scope: string) {
  const wrapper = Array.from(document.querySelectorAll<HTMLElement>('[data-enterprise-focus-scope]'))
    .find(element => element.dataset.enterpriseFocusScope === scope);
  return wrapper?.querySelector<HTMLElement>('[role="dialog"]') || undefined;
}

export function keepModalTabFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'Tab' || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  const dialog = event.currentTarget.querySelector<HTMLElement>('[role="dialog"]');
  if (!dialog || !(event.target instanceof Element) || event.target.closest('[role="dialog"]') !== dialog) return;
  const stops = tabStops(dialog);
  const index = stops.indexOf(document.activeElement as HTMLElement);
  const next = index < 0 ? (event.shiftKey ? stops.length - 1 : 0) : (index + (event.shiftKey ? -1 : 1) + stops.length) % stops.length;
  // Handle every Tab so buttons remain reachable on platforms whose native Tab navigation skips them.
  event.preventDefault();
  event.stopPropagation();
  (stops[next] || dialog).focus({ preventScroll: true });
}

export function restoreDialogControl(target: HTMLElement | undefined, dialog: HTMLElement | undefined) {
  if (target && dialog?.contains(target) && isAvailable(target)) target.focus({ preventScroll: true });
  else if (dialog && isAvailable(dialog)) (tabStops(dialog)[0] || dialog).focus({ preventScroll: true });
}

export function useModalReturnFocus(open: boolean) {
  const scope = useId();
  const wasOpen = useRef(false);
  const pointerTarget = useRef<HTMLElement | undefined>(undefined);
  const returnTarget = useRef<HTMLElement | undefined>(undefined);
  useEffect(() => {
    if (open) return;
    const rememberPointer = (event: PointerEvent) => {
      pointerTarget.current = event.target instanceof Element ? event.target.closest<HTMLElement>(focusSelector) || undefined : undefined;
    };
    const useKeyboardFocus = () => { pointerTarget.current = undefined; };
    document.addEventListener('pointerdown', rememberPointer, true);
    document.addEventListener('keydown', useKeyboardFocus, true);
    return () => {
      document.removeEventListener('pointerdown', rememberPointer, true);
      document.removeEventListener('keydown', useKeyboardFocus, true);
    };
  }, [open]);
  useLayoutEffect(() => {
    if (open && !wasOpen.current) {
      const active = document.activeElement;
      // A mouse click does not focus a button on every platform, so remember the actual opener.
      returnTarget.current = isAvailable(pointerTarget.current) ? pointerTarget.current : active instanceof HTMLElement && active !== document.body && active !== document.documentElement ? active : undefined;
      pointerTarget.current = undefined;
    }
    wasOpen.current = open;
  }, [open]);
  const restore = () => {
    if (wasOpen.current) return;
    const otherDialog = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]'))
      .some(dialog => isAvailable(dialog) && dialog.closest<HTMLElement>('[data-enterprise-focus-scope]')?.dataset.enterpriseFocusScope !== scope);
    // A successful create may already have opened the credential delivery dialog.
    if (otherDialog) return;
    if (isAvailable(returnTarget.current)) returnTarget.current.focus({ preventScroll: true });
    else {
      const body = document.querySelector<HTMLElement>('.enterprise-body');
      const fallback = body?.querySelector<HTMLElement>('main[tabindex]') || (body && tabStops(body)[0]);
      if (isAvailable(fallback || undefined)) fallback?.focus({ preventScroll: true });
    }
    returnTarget.current = undefined;
  };
  return { scope, restore };
}
