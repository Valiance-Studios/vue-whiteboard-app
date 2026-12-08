import type {Page} from '@playwright/test';

import {
  boardLines,
  boardText,
  createBoard,
  dragOnBoard,
  marker,
  saveStatus,
  setBoardMode,
  strokes,
  trayButton,
  writeOnBoard,
} from './support/boards';

import {expect, test} from '@playwright/test';
import {signIn} from './support/auth';

const LONG_LINE = 'A long line of writing that is sure to wrap onto a second line on any board, whatever the width of the window it is shown in';

interface Layout {
  /** The writing's text size, in CSS pixels. */
  fontSize: number;
  /** How many lines the first paragraph wraps onto. */
  lines: number;
  /** Where the first stroke starts and ends across the column, as fractions of its width. */
  strokeSpan: [number, number];
}

/** Measures the sketched layout at a window width, once the board has fitted itself to it. */
async function layoutAt(page: Page, width: number): Promise<Layout> {
  await page.setViewportSize({width, height: 900});
  const surface = page.locator('.whiteboard-sheet__surface');
  // Wait for the column to settle at the new width.
  await expect.poll(() => surface.evaluate((element) => element.getBoundingClientRect().width)).toBeLessThan(width);

  return surface.evaluate((element) => {
    const line = element.querySelector('.ProseMirror p') as HTMLElement;
    const style = getComputedStyle(line);
    const column = element.getBoundingClientRect();
    const stroke = element.querySelector('.sketch-layer__stroke')!.getBoundingClientRect();

    return {
      fontSize: parseFloat(style.fontSize),
      lines: Math.round(line.offsetHeight / parseFloat(style.lineHeight)),
      strokeSpan: [(stroke.left - column.left) / column.width, (stroke.right - column.left) / column.width],
    };
  });
}

async function expectSaved(page: Page): Promise<void> {
  await expect(saveStatus(page)).toContainText('All changes saved');
}

test.describe('sketch mode', () => {
  test.beforeEach(async ({page}) => {
    await signIn(page);
  });

  test('sketches in the marker in hand and keeps the sketch after a reload', async ({page}) => {
    await createBoard(page, 'Sketchbook');
    await setBoardMode(page, 'Sketch');
    await marker(page, 'Red').click();

    await dragOnBoard(page, [0.2, 0.3], [0.6, 0.4]);

    await expect(strokes(page)).toHaveCount(1);
    await expect(strokes(page).first()).toHaveAttribute('data-ink', 'red');
    await expectSaved(page);

    await page.reload();

    await expect(strokes(page)).toHaveCount(1);
    await expect(strokes(page).first()).toHaveAttribute('data-ink', 'red');
  });

  test('locks the writing while sketching', async ({page}) => {
    await createBoard(page, 'Locked');
    await writeOnBoard(page, 'Typed');
    await expectSaved(page);

    await setBoardMode(page, 'Sketch');
    await expect(boardText(page)).toHaveAttribute('contenteditable', 'false');

    await setBoardMode(page, 'Text');
    await expect(boardText(page)).toHaveAttribute('contenteditable', 'true');
    await page.keyboard.insertText(' more');
    await expect(boardText(page)).toHaveText('Typed more');
  });

  test('undoes and redoes sketching, and saves where it ends up', async ({page}) => {
    await createBoard(page, 'Undo');
    await setBoardMode(page, 'Sketch');
    const undo = trayButton(page, 'Undo sketch');
    const redo = trayButton(page, 'Redo sketch');
    await expect(undo).toBeDisabled();

    await dragOnBoard(page, [0.1, 0.2], [0.4, 0.2]);
    await dragOnBoard(page, [0.1, 0.5], [0.4, 0.5]);
    await expect(strokes(page)).toHaveCount(2);

    await undo.click();
    await expect(strokes(page)).toHaveCount(1);
    await undo.click();
    await expect(strokes(page)).toHaveCount(0);
    await expect(undo).toBeDisabled();

    await redo.click();
    await expect(strokes(page)).toHaveCount(1);
    await expectSaved(page);

    await page.reload();

    await expect(strokes(page)).toHaveCount(1);
  });

  test('erases whole strokes, and undoes an erase', async ({page}) => {
    await createBoard(page, 'Eraser');
    await setBoardMode(page, 'Sketch');
    await dragOnBoard(page, [0.1, 0.2], [0.5, 0.2]);
    await dragOnBoard(page, [0.1, 0.6], [0.5, 0.6]);
    await expect(strokes(page)).toHaveCount(2);

    await trayButton(page, 'Eraser').click();
    // Crosses only the first stroke, which goes completely.
    await dragOnBoard(page, [0.3, 0.1], [0.3, 0.3]);

    await expect(strokes(page)).toHaveCount(1);
    await expectSaved(page);
    await page.reload();
    await expect(strokes(page)).toHaveCount(1);

    await setBoardMode(page, 'Sketch');
    await trayButton(page, 'Eraser').click();
    await dragOnBoard(page, [0.3, 0.5], [0.3, 0.7]);
    await expect(strokes(page)).toHaveCount(0);

    await trayButton(page, 'Undo sketch').click();
    await expect(strokes(page)).toHaveCount(1);
  });

  test('wraps sketched writing at the same places at any width, keeping strokes on it', async ({page}) => {
    await createBoard(page, 'Wrapping');
    await writeOnBoard(page, LONG_LINE);
    await setBoardMode(page, 'Sketch');
    await dragOnBoard(page, [0.2, 0.05], [0.5, 0.05]);
    await expectSaved(page);

    const wide = await layoutAt(page, 1400);
    const narrow = await layoutAt(page, 800);

    expect(wide.lines).toBeGreaterThan(1);
    expect(narrow.lines).toBe(wide.lines);
    expect(narrow.fontSize).toBeLessThan(wide.fontSize);
    expect(narrow.strokeSpan[0]).toBeCloseTo(wide.strokeSpan[0], 2);
    expect(narrow.strokeSpan[1]).toBeCloseTo(wide.strokeSpan[1], 2);
  });

  test('keeps sketched writing readable on a phone, scrolling it sideways', async ({page}) => {
    await createBoard(page, 'Pocket Sketch');
    await writeOnBoard(page, LONG_LINE);
    await setBoardMode(page, 'Sketch');
    await dragOnBoard(page, [0.1, 0.05], [0.3, 0.05]);
    await expectSaved(page);

    await page.setViewportSize({width: 360, height: 640});

    await expect.poll(() => boardLines(page).first().evaluate((line) => parseFloat(getComputedStyle(line).fontSize))).toBe(15);
    const scrollsSideways = await page.locator('.whiteboard-sheet__writing').evaluate((writing) => writing.scrollWidth > writing.clientWidth);
    expect(scrollsSideways).toBe(true);
    const pageScrollsSideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(pageScrollsSideways).toBe(false);
  });

  test('lets a board without sketches reflow as before', async ({page}) => {
    await createBoard(page, 'Plain Writing');
    await writeOnBoard(page, LONG_LINE);
    await page.setViewportSize({width: 360, height: 640});

    await expect.poll(() => boardLines(page).first().evaluate((line) => parseFloat(getComputedStyle(line).fontSize))).toBe(24);
    const scrollsSideways = await page.locator('.whiteboard-sheet__writing').evaluate((writing) => writing.scrollWidth > writing.clientWidth);
    expect(scrollsSideways).toBe(false);
  });

  test('undoes and redoes sketching from the keyboard', async ({page}) => {
    await createBoard(page, 'Shortcuts');
    await setBoardMode(page, 'Sketch');
    await dragOnBoard(page, [0.1, 0.2], [0.4, 0.2]);
    await expect(strokes(page)).toHaveCount(1);

    await page.keyboard.press('ControlOrMeta+Z');
    await expect(strokes(page)).toHaveCount(0);

    await page.keyboard.press('ControlOrMeta+Y');
    await expect(strokes(page)).toHaveCount(1);

    await page.keyboard.press('ControlOrMeta+Shift+Z');
    await expect(strokes(page)).toHaveCount(1);
  });

  test('moves between the tray controls with the arrow keys', async ({page}) => {
    await createBoard(page, 'Keys');
    const tray = page.getByRole('toolbar', {name: 'Marker tray'});
    // The editor focuses itself once it is ready; wait for that, so it cannot take focus back from the tray.
    await expect(boardText(page)).toBeFocused();
    await trayButton(page, 'Text').focus();
    await expect(trayButton(page, 'Text')).toBeFocused();

    await page.keyboard.press('ArrowRight');
    await expect(trayButton(page, 'Sketch')).toBeFocused();

    await page.keyboard.press('ArrowRight');
    await expect(marker(page, 'RGB')).toBeFocused();

    await page.keyboard.press('End');
    await expect(marker(page, 'Orange')).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(marker(page, 'Orange')).toHaveAttribute('aria-pressed', 'true');
    await expect(tray).toBeVisible();
  });

  test('marks a sketched board in the collection', async ({page}) => {
    await createBoard(page, 'Plain Board');
    await page.goBack();
    await createBoard(page, 'Sketched Board');
    await setBoardMode(page, 'Sketch');
    await dragOnBoard(page, [0.2, 0.2], [0.5, 0.5]);
    await expectSaved(page);

    await page.goBack();

    const card = (title: string) => page.locator('.board-card').filter({hasText: title});
    await expect(card('Sketched Board').getByRole('img', {name: 'Has sketches'})).toBeVisible();
    await expect(card('Plain Board').getByRole('img', {name: 'Has sketches'})).toHaveCount(0);
  });
});

test('keeps demo mode sketches in the browser', async ({page}) => {
  await page.goto('/login');
  await page.getByRole('button', {name: 'Demo Mode'}).click();
  await page.getByRole('dialog').getByLabel('Your name').fill('Grace');
  await page.getByRole('dialog').getByRole('button', {name: 'Start'}).click();
  await createBoard(page, 'Demo Sketch');
  await setBoardMode(page, 'Sketch');

  await dragOnBoard(page, [0.2, 0.3], [0.6, 0.4]);
  await expectSaved(page);
  await page.reload();

  await expect(strokes(page)).toHaveCount(1);
});
