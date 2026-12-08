import type {RovingFocus} from '@/utils/rovingFocus';

import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import {installRovingFocus} from '@/utils/rovingFocus';

describe('installRovingFocus', () => {
  let bar: HTMLElement;
  let roving: RovingFocus;

  const buttons = (): HTMLButtonElement[] => [...bar.querySelectorAll('button')];
  const press = (key: string): void => {
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}));
  };

  beforeEach(() => {
    bar = document.createElement('div');
    bar.innerHTML = '<div><button>A</button><button>B</button></div><button disabled>C</button><button>D</button>';
    document.body.append(bar);
    roving = installRovingFocus(bar);
  });

  afterEach(() => {
    roving.remove();
    bar.remove();
  });

  it('leaves only the first enabled button in the tab order', () => {
    expect(buttons().map((button) => button.tabIndex)).toEqual([0, -1, -1, -1]);
  });

  it('moves focus with the arrow keys across groups, skipping disabled buttons and wrapping', () => {
    buttons()[0].focus();
    press('ArrowRight');
    expect(document.activeElement?.textContent).toBe('B');

    press('ArrowRight');
    expect(document.activeElement?.textContent).toBe('D');

    press('ArrowRight');
    expect(document.activeElement?.textContent).toBe('A');

    press('ArrowLeft');
    expect(document.activeElement?.textContent).toBe('D');
  });

  it('moves to the ends with Home and End, and gives the tab stop to the focused button', () => {
    buttons()[0].focus();
    press('End');
    expect(document.activeElement?.textContent).toBe('D');
    expect(buttons()[3].tabIndex).toBe(0);
    expect(buttons()[0].tabIndex).toBe(-1);

    press('Home');
    expect(document.activeElement?.textContent).toBe('A');
  });

  it('keeps the tab stop on the current button when the buttons change, or moves it to the first', () => {
    buttons()[1].focus();
    const added = document.createElement('button');
    bar.append(added);
    roving.refresh();
    expect(buttons()[1].tabIndex).toBe(0);
    expect(added.tabIndex).toBe(-1);

    buttons()[1].remove();
    roving.refresh();
    expect(buttons()[0].tabIndex).toBe(0);
  });
});
