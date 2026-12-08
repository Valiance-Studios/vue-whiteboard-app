import type {SeedBoard} from '@/types/board';

import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {clearDemoBoards, LocalStorageBoardRepository} from '@/repositories/LocalStorageBoardRepository';

const BOARDS_KEY = 'whiteboard.demo.boards';

const SEED_BOARDS: SeedBoard[] = [
  {
    title: 'Welcome',
    content: 'Hi there',
    inks: [
      {ink: 'blue', length: 3},
      {ink: 'red', length: 5},
    ],
  },
  {title: 'Plans', content: '', inks: []},
];

function repository(seedBoards: SeedBoard[] = []): LocalStorageBoardRepository {
  // A new instance per call, as `createBoardRepository` makes them.
  return new LocalStorageBoardRepository(localStorage, 'demo', seedBoards);
}

describe('LocalStorageBoardRepository', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('creates a board with a trimmed title, searchable title, and audit stamps', async () => {
    const id = await repository().create({title: '  Sprint Plan  '});

    const board = await repository().get(id);

    expect(board).toMatchObject({id, title: 'Sprint Plan', titleSearchable: 'sprint plan', content: '', inks: []});
    expect(board?.createdAt.uid).toBe('demo');
    expect(board?.createdAt.time).toBeInstanceOf(Date);
  });

  it('lists every board, kept across instances', async () => {
    await repository().create({title: 'Zebra'});
    await repository().create({title: 'Apple'});

    expect((await repository().list()).map((board) => board.title).sort()).toEqual(['Apple', 'Zebra']);
  });

  it('starts empty', async () => {
    await expect(repository().list()).resolves.toEqual([]);
    await expect(repository().get('missing')).resolves.toBeNull();
  });

  it('saves writing and its colors, and re-stamps updatedAt', async () => {
    const id = await repository().create({title: 'Notes'});
    const created = await repository().get(id);
    const inks = [
      {ink: 'blue' as const, length: 6},
      {ink: 'red' as const, length: 5},
    ];

    await repository().update(id, {content: 'Hello world', inks, hasSketches: false});
    const updated = await repository().get(id);

    expect(updated).toMatchObject({content: 'Hello world', inks, hasSketches: false});
    expect(updated?.createdAt).toEqual(created?.createdAt);
    expect(updated?.updatedAt.time.getTime()).toBeGreaterThanOrEqual(created?.updatedAt.time.getTime() ?? 0);
  });

  it('renames a board, trimming the title and keeping the writing', async () => {
    const id = await repository().create({title: 'Old'});
    await repository().update(id, {content: 'Hi', inks: [{ink: 'red', length: 2}], hasSketches: false});

    await repository().rename(id, '  New Title  ');

    await expect(repository().get(id)).resolves.toMatchObject({
      title: 'New Title',
      titleSearchable: 'new title',
      content: 'Hi',
    });
  });

  it('deletes only the given board', async () => {
    const gone = await repository().create({title: 'Gone'});
    await repository().create({title: 'Kept'});

    await repository().delete(gone);

    await expect(repository().get(gone)).resolves.toBeNull();
    expect((await repository().list()).map((board) => board.title)).toEqual(['Kept']);
  });

  it('rejects creating a board with a blank title', async () => {
    await expect(repository().create({title: '   '})).rejects.toThrow();
    await expect(repository().list()).resolves.toEqual([]);
  });

  it('rejects renaming a board to a blank title, keeping the old one', async () => {
    const id = await repository().create({title: 'Name'});

    await expect(repository().rename(id, '   ')).rejects.toThrow();
    await expect(repository().get(id)).resolves.toMatchObject({title: 'Name'});
  });

  it('rejects renaming or deleting a board that does not exist', async () => {
    await expect(repository().rename('missing', 'Anything')).rejects.toThrow();
    await expect(repository().delete('missing')).rejects.toThrow();
  });

  it('rejects an update to a board that does not exist', async () => {
    await expect(repository().update('missing', {content: 'anything', inks: [], hasSketches: false})).rejects.toThrow();
  });

  it('rejects a save that does not fit in storage', async () => {
    const id = await repository().create({title: 'Big'});
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });

    await expect(repository().update(id, {content: 'x', inks: [], hasSketches: false})).rejects.toThrow(
      'Quota exceeded',
    );
    setItem.mockRestore();
  });

  it('reads colors that do not fit the text as the default ink', async () => {
    const id = await repository().create({title: 'Odd'});
    const stored = JSON.parse(localStorage.getItem(BOARDS_KEY) ?? '[]') as Array<Record<string, unknown>>;
    stored[0] = {...stored[0], content: 'Hi', inks: []};
    localStorage.setItem(BOARDS_KEY, JSON.stringify(stored));

    await expect(repository().get(id)).resolves.toMatchObject({inks: [{ink: 'blue', length: 2}]});
  });

  describe('seed boards', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('starts storage that has never held boards with them', async () => {
      const boards = await repository(SEED_BOARDS).list();

      expect(boards).toMatchObject([
        {title: 'Welcome', titleSearchable: 'welcome', content: 'Hi there', inks: SEED_BOARDS[0]?.inks},
        {title: 'Plans', content: ''},
      ]);
      expect(boards[0]?.createdAt.uid).toBe('demo');
    });

    it('stamps them all with the same moment, even when the clock ticks between them', async () => {
      let tick = 0;
      vi.spyOn(Date.prototype, 'toISOString').mockImplementation(
        () => `2026-01-01T00:00:00.${String(tick++).padStart(3, '0')}Z`,
      );

      const boards = await repository(SEED_BOARDS).list();

      expect(new Set(boards.map((board) => board.createdAt.time.getTime())).size).toBe(1);
      expect(new Set(boards.map((board) => board.updatedAt.time.getTime())).size).toBe(1);
    });

    it('keeps their ids from one read to the next', async () => {
      const [first] = await repository(SEED_BOARDS).list();

      await expect(repository(SEED_BOARDS).get(first?.id ?? '')).resolves.toMatchObject({title: 'Welcome'});
    });

    it('does not bring them back once every board is deleted', async () => {
      for (const board of await repository(SEED_BOARDS).list()) {
        await repository(SEED_BOARDS).delete(board.id);
      }

      await expect(repository(SEED_BOARDS).list()).resolves.toEqual([]);
    });

    it('adds them back after the demo boards are cleared', async () => {
      await repository(SEED_BOARDS).create({title: 'Mine'});

      clearDemoBoards(localStorage);

      expect((await repository(SEED_BOARDS).list()).map((board) => board.title)).toEqual(['Welcome', 'Plans']);
    });

    it('are not added to storage that already holds boards', async () => {
      await repository().create({title: 'Mine'});

      expect((await repository(SEED_BOARDS).list()).map((board) => board.title)).toEqual(['Mine']);
    });
  });
});
