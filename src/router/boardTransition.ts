import type {RouteLocationNormalized, Router} from 'vue-router';

import {RouteName} from './routes';

/** The `view-transition-name` the card's preview and the board's sheet share while one morphs into the other. */
export const BOARD_TRANSITION_NAME = 'board';

/**
 * How long a transition waits for the entering element. The board's sheet appears only once the board has loaded,
 * and the old page stays frozen while the transition waits, so a slow load goes ahead without the morph.
 */
const ENTERING_TIMEOUT_MS = 1000;

/** The elements a navigation morphs between, as selectors, and what takes focus once it is done, if anything. */
export interface BoardTransitionPair {
  leaving: string;
  entering: string;
  focus: string | null;
}

function cardSelector(boardId: string): string {
  return `.board-card[data-board-id="${CSS.escape(boardId)}"]`;
}

/** The pair for opening a board from its card or going back to the collection; `null` for any other navigation. */
export function boardTransitionPair(
  to: RouteLocationNormalized,
  from: RouteLocationNormalized,
): BoardTransitionPair | null {
  if (from.name === RouteName.BoardCollection && to.name === RouteName.Board) {
    return {
      leaving: `${cardSelector(String(to.params.id))} .board-card__board`,
      entering: '.board-view__sheet',
      // The board's editor takes focus itself as it opens.
      focus: null,
    };
  }

  if (from.name === RouteName.Board && to.name === RouteName.BoardCollection) {
    const card = cardSelector(String(from.params.id));

    return {leaving: '.board-view__sheet', entering: `${card} .board-card__board`, focus: `${card} .board-card__title`};
  }

  return null;
}

/**
 * Whether the browser animated the last history navigation itself, such as Safari's swipe back. Set from
 * `popstate`, which fires before the router runs its guards, and cleared by the next navigation's check.
 */
let browserAnimatedNavigation = false;

function canAnimate(): boolean {
  const browserAnimated = browserAnimatedNavigation;
  browserAnimatedNavigation = false;

  return (
    'startViewTransition' in document && !matchMedia('(prefers-reduced-motion: reduce)').matches && !browserAnimated
  );
}

/** The first element matching `selector`, waiting for it to be rendered, or `null` after `timeoutMs`. */
function waitForElement(selector: string, timeoutMs: number): Promise<HTMLElement | null> {
  const found = document.querySelector<HTMLElement>(selector);

  if (found) {
    return Promise.resolve(found);
  }

  return new Promise((resolve) => {
    const finish = (element: HTMLElement | null): void => {
      observer.disconnect();
      clearTimeout(timer);
      resolve(element);
    };
    const observer = new MutationObserver(() => {
      const element = document.querySelector<HTMLElement>(selector);

      if (element) {
        finish(element);
      }
    });
    const timer = setTimeout(() => finish(null), timeoutMs);
    observer.observe(document.body, {childList: true, subtree: true});
  });
}

/** Moves focus to the new view, since the element that had it (such as the back button) is gone. */
async function focusNewView(selector: string | null): Promise<void> {
  if (!selector) {
    return;
  }

  const element = await waitForElement(selector, ENTERING_TIMEOUT_MS);
  element?.focus({preventScroll: true});
}

/**
 * Morphs a board's card into the board when it is opened, and back again when returning to the collection, with
 * the View Transitions API. Only that pair animates, and only for the length of the transition. Without the API,
 * with reduced motion, or when the browser animated a swipe back itself, the route changes as it always has. Either way, returning to the collection focuses the board's card.
 */
export function installBoardTransition(router: Router): void {
  let active: ViewTransition | null = null;

  addEventListener('popstate', (event) => {
    browserAnimatedNavigation = event.hasUAVisualTransition;
  });

  router.beforeResolve((to, from) => {
    const pair = boardTransitionPair(to, from);
    active?.skipTransition();

    if (!pair) {
      return true;
    }

    const leaving = document.querySelector<HTMLElement>(pair.leaving);

    if (!leaving || !canAnimate()) {
      void focusNewView(pair.focus);

      return true;
    }

    leaving.style.viewTransitionName = BOARD_TRANSITION_NAME;
    let entering: HTMLElement | null = null;

    return new Promise<void>((proceed) => {
      const transition = document.startViewTransition(async () => {
        // The old state is captured, so the name moves to the entering element, the only one that may have it now.
        leaving.style.viewTransitionName = '';
        proceed();
        entering = await waitForElement(pair.entering, ENTERING_TIMEOUT_MS);

        if (entering) {
          entering.style.viewTransitionName = BOARD_TRANSITION_NAME;
        }
      });
      active = transition;

      void transition.finished.finally(() => {
        if (entering) {
          entering.style.viewTransitionName = '';
        }

        if (active === transition) {
          active = null;
        }

        void focusNewView(pair.focus);
      });
    });
  });
}
