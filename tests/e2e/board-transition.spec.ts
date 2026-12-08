import type {Page} from '@playwright/test';

import {expect, test} from '@playwright/test';
import {boardText} from './support/boards';

declare global {
  interface Window {
    /** The pseudo-elements each view transition animated, recorded once its animations start. */
    transitionAnimations: string[][];
  }
}

/** Records every view transition's animated pseudo-elements in `window.transitionAnimations`. */
async function recordTransitions(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.transitionAnimations = [];

    if (!('startViewTransition' in document)) {
      return;
    }

    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (update) => {
      const transition = start(update);
      void transition.ready.then(() => {
        window.transitionAnimations.push(
          document.getAnimations().map((animation) => (animation.effect as KeyframeEffect).pseudoElement ?? ''),
        );
      });

      return transition;
    };
  });
}

function transitions(page: Page): Promise<string[][]> {
  return page.evaluate(() => window.transitionAnimations);
}

/** Elements still carrying a view-transition-name set from script. */
function namedElements(page: Page): Promise<number> {
  return page.evaluate(
    () => [...document.querySelectorAll<HTMLElement>('*')].filter((element) => element.style.viewTransitionName).length,
  );
}

const card = (page: Page) => page.locator('.board-card', {hasText: 'Sprint Planning'});

test.beforeEach(async ({page}) => {
  await recordTransitions(page);
  await page.goto('/demo');
  await expect(card(page)).toBeVisible();
});

test('opening a board morphs its card into the board, and back to its card, which takes focus', async ({page}) => {
  await card(page).getByRole('link', {name: 'Sprint Planning'}).click();

  await expect(page).toHaveURL(/\/boards\/[^/]+$/);
  await expect(boardText(page)).toBeFocused();
  expect(await transitions(page)).toEqual([expect.arrayContaining(['::view-transition-group(board)'])]);
  await expect.poll(() => namedElements(page)).toBe(0);

  await page.goBack();

  await expect(page).toHaveURL(/\/boards$/);
  await expect(card(page).getByRole('link', {name: 'Sprint Planning'})).toBeFocused();
  expect(await transitions(page)).toEqual([
    expect.arrayContaining(['::view-transition-group(board)']),
    expect.arrayContaining(['::view-transition-group(board)']),
  ]);
  await expect.poll(() => namedElements(page)).toBe(0);
});

test.describe('with reduced motion', () => {
  test.use({reducedMotion: 'reduce'});

  test('opening and leaving a board does not animate, and focus still returns to the card', async ({page}) => {
    await card(page).getByRole('link', {name: 'Sprint Planning'}).click();

    await expect(boardText(page)).toBeFocused();

    await page.goBack();

    await expect(card(page).getByRole('link', {name: 'Sprint Planning'})).toBeFocused();
    expect(await transitions(page)).toEqual([]);
  });
});
