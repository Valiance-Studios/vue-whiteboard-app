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

const LONG_LINE =
  'A long line of writing that is sure to wrap onto a second line on any board, whatever the width of the window it is shown in';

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
  // And for the sketch to rescale: its ResizeObserver, and the render that follows, run in the frame after the
  // column resizes, so two frames on, both are done.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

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

    await expect
      .poll(() =>
        boardLines(page)
          .first()
          .evaluate((line) => parseFloat(getComputedStyle(line).fontSize)),
      )
      .toBe(15);
    const scrollsSideways = await page
      .locator('.whiteboard-sheet__writing')
      .evaluate((writing) => writing.scrollWidth > writing.clientWidth);
    expect(scrollsSideways).toBe(true);
    const pageScrollsSideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(pageScrollsSideways).toBe(false);
  });

  test('keeps the text size when a wide board switches to sketch mode', async ({page}) => {
    // Wide enough that the board's width, not the 24px minimum, sets the text size.
    await page.setViewportSize({width: 1400, height: 900});
    await createBoard(page, 'Same Size');
    await writeOnBoard(page, LONG_LINE);
    const textSize = (): Promise<number> =>
      boardLines(page)
        .first()
        .evaluate((line) => parseFloat(getComputedStyle(line).fontSize));
    const inText = await textSize();
    expect(inText).toBeGreaterThan(24);

    await setBoardMode(page, 'Sketch');

    expect(await textSize()).toBeCloseTo(inText, 1);
  });

  test('lets a board without sketches reflow on a phone at 24px, without scrolling sideways', async ({page}) => {
    await createBoard(page, 'Plain Writing');
    await writeOnBoard(page, LONG_LINE);
    await page.setViewportSize({width: 360, height: 640});

    await expect
      .poll(() =>
        boardLines(page)
          .first()
          .evaluate((line) => parseFloat(getComputedStyle(line).fontSize)),
      )
      .toBe(24);
    const scrollsSideways = await page
      .locator('.whiteboard-sheet__writing')
      .evaluate((writing) => writing.scrollWidth > writing.clientWidth);
    expect(scrollsSideways).toBe(false);
  });

  test('lets a pen take over from a hand, and ignores a palm while the pen draws', async ({page}) => {
    await createBoard(page, 'Pencil');
    // Enough writing that the board scrolls, so a palm could move it.
    await writeOnBoard(page, Array.from({length: 40}, (_, line) => `Line ${line + 1}`).join('\n'));
    await setBoardMode(page, 'Sketch');
    // Positions on the part of the board in view, since the writing runs off the bottom.
    const writing = page.locator('.whiteboard-sheet__writing');
    const box = (await writing.boundingBox())!;
    const at = (x: number, y: number): {x: number; y: number} => ({
      x: box.x + box.width * x,
      y: box.y + box.height * y,
    });
    expect(await writing.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
    const scrollTop = await writing.evaluate((element) => element.scrollTop);

    // Real touch and pen input, as an iPad sends it, which Playwright's own API cannot mix.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', {enabled: true, maxTouchPoints: 5});
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{...at(x, y), id: 1}],
      });
    const pen = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number, y: number) =>
      cdp.send('Input.dispatchMouseEvent', {
        type,
        ...at(x, y),
        pointerType: 'pen',
        button: type === 'mouseMoved' ? 'none' : 'left',
        buttons: type === 'mouseReleased' ? 0 : 1,
        clickCount: 1,
        force: 0.5,
      });

    // The hand touches down first and starts a stroke, then the pen lands and takes over.
    await touch('touchStart', 0.1, 0.8);
    await touch('touchMove', 0.2, 0.8);
    await pen('mousePressed', 0.3, 0.2);

    // The palm moves while the pen draws: it neither draws nor scrolls the board.
    for (let step = 1; step <= 10; step++) {
      await pen('mouseMoved', 0.3 + step * 0.03, 0.2);
      await touch('touchMove', 0.2, 0.8 - step * 0.03);
    }

    await pen('mouseReleased', 0.6, 0.2);
    await touch('touchEnd', 0, 0);

    await expect(strokes(page)).toHaveCount(1);
    const stroke = (await strokes(page).first().boundingBox())!;
    // Only the pen's line, across the top: nothing of the hand's near the bottom.
    expect(stroke.y + stroke.height).toBeLessThan(at(0, 0.5).y);
    expect(await writing.evaluate((element) => element.scrollTop)).toBe(scrollTop);
  });

  test('keeps a press from selecting the writing while sketching', async ({page}) => {
    await createBoard(page, 'No selection');
    await writeOnBoard(page, 'Typed');
    await setBoardMode(page, 'Sketch');

    await expect(boardText(page)).toHaveCSS('user-select', 'none');
    await expect(page.locator('.sketch-layer')).toHaveCSS('touch-action', 'none');

    await setBoardMode(page, 'Text');
    await expect(boardText(page)).not.toHaveCSS('user-select', 'none');
  });

  test('waits for a pause with the pen up before saving the sketch', async ({page}) => {
    await createBoard(page, 'Long strokes');
    await setBoardMode(page, 'Sketch');
    await dragOnBoard(page, [0.1, 0.2], [0.4, 0.2]);

    // A long stroke started straight after: the first is still not saved well past the pause.
    const box = (await page.locator('.whiteboard-sheet__surface').boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5, {steps: 5});
    await page.waitForTimeout(3000);
    await expect(saveStatus(page)).toContainText('Saving…');

    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, {steps: 5});
    await page.mouse.up();
    await expectSaved(page);

    await page.reload();

    await expect(strokes(page)).toHaveCount(2);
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
