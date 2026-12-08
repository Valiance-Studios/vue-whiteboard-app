/** The controls a toolbar's arrow keys move between: its enabled buttons, in DOM order. */
const ITEM_SELECTOR = 'button:not(:disabled)';

const STEPS: Readonly<Record<string, number>> = {ArrowRight: 1, ArrowLeft: -1};

export interface RovingFocus {
  /** Gives the tab stop to one item again after the toolbar's buttons change, e.g. tools shown or hidden. */
  refresh(): void;
  remove(): void;
}

/** Whether the browser provides `focusgroup` itself, so no fallback is needed. */
export function supportsFocusgroup(): boolean {
  return 'focusGroup' in HTMLElement.prototype;
}

/**
 * Makes a horizontal toolbar one tab stop, with the arrow keys (and Home and End) moving between its buttons,
 * as `focusgroup="toolbar wrap"` does natively. For browsers without `focusgroup`. The items are looked up at
 * event time, so buttons the toolbar shows or hides later take part too.
 */
export function installRovingFocus(bar: HTMLElement): RovingFocus {
  const items = (): HTMLElement[] => [...bar.querySelectorAll<HTMLElement>(ITEM_SELECTOR)];
  let current: HTMLElement | null = null;

  const activate = (target: HTMLElement): void => {
    current = target;

    // Disabled buttons too, so one that is enabled later does not join the tab order by itself.
    for (const item of bar.querySelectorAll<HTMLElement>('button')) {
      item.tabIndex = item === target ? 0 : -1;
    }
  };

  const refresh = (): void => {
    const all = items();
    activate(current && all.includes(current) ? current : all[0]);
  };

  const onFocusIn = (event: FocusEvent): void => {
    const target = event.target as HTMLElement;

    if (items().includes(target)) {
      activate(target);
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    const all = items();
    const index = all.indexOf(event.target as HTMLElement);

    if (index === -1 || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }

    let next: number;

    if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = all.length - 1;
    } else if (event.key in STEPS) {
      // Read at event time, so a change of direction is honored.
      const step = getComputedStyle(bar).direction === 'rtl' ? -STEPS[event.key] : STEPS[event.key];
      next = (index + step + all.length) % all.length;
    } else {
      return;
    }

    event.preventDefault();
    all[next].focus();
  };

  bar.addEventListener('focusin', onFocusIn);
  bar.addEventListener('keydown', onKeyDown);
  refresh();

  return {
    refresh,
    remove(): void {
      bar.removeEventListener('focusin', onFocusIn);
      bar.removeEventListener('keydown', onKeyDown);

      for (const item of bar.querySelectorAll('button')) {
        item.removeAttribute('tabindex');
      }
    },
  };
}
