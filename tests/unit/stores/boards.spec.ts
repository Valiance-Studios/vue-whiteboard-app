import type {Board} from '@/types/board';
import type {BoardRepository, SketchRepository} from '@/repositories';

import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {createPinia, setActivePinia} from 'pinia';
import {createBoardRepository, createSketchRepository} from '@/repositories';
import {useAuthStore} from '@/stores/auth';
import {useBoardsStore} from '@/stores/boards';
import {BoardSortField, SortDirection} from '@/utils/boardSort';

vi.mock('@/firebase', () => ({auth: {}, db: {}}));
vi.mock('@/repositories', () => ({createBoardRepository: vi.fn(), createSketchRepository: vi.fn()}));

const SESSION_USER = {uid: 'u1', kind: 'google' as const, displayName: 'Test', email: null, photoURL: null};

function makeBoard(id: string, title: string, updatedAt = '2026-01-01T00:00:00Z'): Board {
  const createdAt = {uid: 'u1', time: new Date('2026-01-01T00:00:00Z')};

  return {
    id,
    title,
    titleSearchable: title.toLowerCase(),
    content: '',
    inks: [],
    hasSketches: false,
    createdAt,
    updatedAt: {uid: 'u1', time: new Date(updatedAt)},
  };
}

function titlesOf(boards: Board[]): string[] {
  return boards.map((board) => board.title);
}

describe('boards store', () => {
  let repository: {[method in keyof BoardRepository]: ReturnType<typeof vi.fn>};
  let sketches: {[method in keyof SketchRepository]: ReturnType<typeof vi.fn>};

  beforeEach(() => {
    setActivePinia(createPinia());
    useAuthStore().user = {...SESSION_USER};

    repository = {list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), rename: vi.fn(), delete: vi.fn()};
    vi.mocked(createBoardRepository).mockReturnValue(repository as unknown as BoardRepository);
    sketches = {list: vi.fn(), add: vi.fn(), remove: vi.fn()};
    vi.mocked(createSketchRepository).mockReturnValue(sketches as unknown as SketchRepository);
  });

  describe('load', () => {
    it("stores all of the user's boards", async () => {
      const boards = [makeBoard('1', 'Alpha')];
      repository.list.mockResolvedValue(boards);
      const store = useBoardsStore();

      await store.load();

      expect(store.boards).toEqual(boards);
      expect(store.loading).toBe(false);
      expect(store.error).toBeNull();
    });

    it('sets an error message when loading fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      repository.list.mockRejectedValue(new Error('permission-denied'));
      const store = useBoardsStore();

      await store.load();

      expect(store.error).toMatch(/could not load/i);
      expect(store.loading).toBe(false);
    });

    it('discards results if the session changed while loading', async () => {
      let resolveList!: (boards: Board[]) => void;
      repository.list.mockReturnValue(
        new Promise<Board[]>((resolve) => {
          resolveList = resolve;
        }),
      );
      const store = useBoardsStore();

      const loading = store.load();
      useAuthStore().user = null;
      resolveList([makeBoard('1', 'Previous user board')]);
      await loading;

      expect(store.boards).toEqual([]);
    });
  });

  describe('visibleBoards', () => {
    beforeEach(() => {
      useBoardsStore().boards = [
        makeBoard('1', 'Retro Notes'),
        makeBoard('2', 'project beta'),
        makeBoard('3', 'Project Alpha'),
        makeBoard('4', 'Sprint 10'),
        makeBoard('5', 'Sprint 9'),
      ];
    });

    it('sorts boards updated at the same time by title (case-insensitive, numeric-aware)', () => {
      expect(titlesOf(useBoardsStore().visibleBoards)).toEqual([
        'Project Alpha',
        'project beta',
        'Retro Notes',
        'Sprint 9',
        'Sprint 10',
      ]);
    });

    it('returns the most recently updated boards first', () => {
      const store = useBoardsStore();
      store.boards = [
        makeBoard('1', 'Oldest', '2026-01-01T00:00:00Z'),
        makeBoard('2', 'Newest', '2026-03-01T00:00:00Z'),
        makeBoard('3', 'Middle', '2026-02-01T00:00:00Z'),
      ];

      expect(titlesOf(store.visibleBoards)).toEqual(['Newest', 'Middle', 'Oldest']);

      store.searchTerm = 'e';

      expect(titlesOf(store.visibleBoards)).toEqual(['Newest', 'Middle', 'Oldest']);
    });

    it('applies the chosen sort to the search results', () => {
      const store = useBoardsStore();
      store.sort = {field: BoardSortField.Title, direction: SortDirection.Descending};
      store.searchTerm = 'sprint';

      expect(titlesOf(store.visibleBoards)).toEqual(['Sprint 10', 'Sprint 9']);
    });

    it('matches the search term anywhere in the title, ignoring case and surrounding whitespace', () => {
      const store = useBoardsStore();
      store.searchTerm = '  ALPHA ';

      expect(titlesOf(store.visibleBoards)).toEqual(['Project Alpha']);

      store.searchTerm = 'pro';

      expect(titlesOf(store.visibleBoards)).toEqual(['Project Alpha', 'project beta']);
    });

    it('treats a whitespace-only term as no search', () => {
      const store = useBoardsStore();
      store.searchTerm = '   ';

      expect(store.visibleBoards).toHaveLength(5);
    });

    it('returns no boards when nothing matches', () => {
      const store = useBoardsStore();
      store.searchTerm = 'zzz';

      expect(store.visibleBoards).toEqual([]);
    });
  });

  it('gets a single board through the repository', async () => {
    const board = makeBoard('1', 'Alpha');
    repository.get.mockResolvedValue(board);

    await expect(useBoardsStore().getBoard('1')).resolves.toBe(board);
    expect(repository.get).toHaveBeenCalledWith('1');
  });

  it('creates boards through the repository and returns the new id', async () => {
    repository.create.mockResolvedValue('new-id');

    await expect(useBoardsStore().createBoard({title: 'Plans'})).resolves.toBe('new-id');
    expect(repository.create).toHaveBeenCalledWith({title: 'Plans'});
  });

  it('renames a board and updates it in the loaded list', async () => {
    repository.list.mockResolvedValue([makeBoard('1', 'Old Name'), makeBoard('2', 'Other')]);
    const store = useBoardsStore();
    await store.load();

    await store.renameBoard('1', '  New Name  ');

    expect(repository.rename).toHaveBeenCalledWith('1', '  New Name  ');
    expect(store.boards[0]).toMatchObject({title: 'New Name', titleSearchable: 'new name'});
    expect(titlesOf(store.visibleBoards)).toEqual(['New Name', 'Other']);
  });

  it('keeps the loaded title when a rename fails', async () => {
    repository.list.mockResolvedValue([makeBoard('1', 'Old Name')]);
    repository.rename.mockRejectedValue(new Error('permission-denied'));
    const store = useBoardsStore();
    await store.load();

    await expect(store.renameBoard('1', 'New Name')).rejects.toThrow('permission-denied');
    expect(store.boards[0].title).toBe('Old Name');
  });

  it('deletes a board and drops it from the loaded list', async () => {
    repository.list.mockResolvedValue([makeBoard('1', 'Gone'), makeBoard('2', 'Kept')]);
    const store = useBoardsStore();
    await store.load();

    await store.deleteBoard('1');

    expect(repository.delete).toHaveBeenCalledWith('1');
    expect(store.boards.map((board) => board.title)).toEqual(['Kept']);
  });

  it('keeps a board in the loaded list when deleting it fails', async () => {
    repository.list.mockResolvedValue([makeBoard('1', 'Kept')]);
    repository.delete.mockRejectedValue(new Error('permission-denied'));
    const store = useBoardsStore();
    await store.load();

    await expect(store.deleteBoard('1')).rejects.toThrow('permission-denied');
    expect(store.boards).toHaveLength(1);
  });

  it('saves board writing through the repository', async () => {
    const writing = {content: 'Milk, eggs', inks: [{ink: 'red' as const, length: 10}], hasSketches: false};

    await useBoardsStore().saveBoardWriting('1', writing);

    expect(repository.update).toHaveBeenCalledWith('1', writing);
  });

  it('loads, adds and removes strokes through the sketch repository', async () => {
    const stroke = {
      id: 's1',
      ink: 'red' as const,
      pen: false,
      points: [[1, 2, 0.5] as [number, number, number]],
      drawnAt: 1,
    };
    sketches.list.mockResolvedValue([stroke]);
    const store = useBoardsStore();

    await expect(store.getStrokes('1')).resolves.toEqual([stroke]);
    await store.addStroke('1', stroke);
    await store.removeStroke('1', 's1');

    expect(sketches.list).toHaveBeenCalledWith('1');
    expect(sketches.add).toHaveBeenCalledWith('1', stroke);
    expect(sketches.remove).toHaveBeenCalledWith('1', 's1');
  });

  it('propagates a failed save to the caller', async () => {
    repository.update.mockRejectedValue(new Error('permission-denied'));

    await expect(
      useBoardsStore().saveBoardWriting('1', {content: 'Milk, eggs', inks: [], hasSketches: false}),
    ).rejects.toThrow('permission-denied');
  });

  it('refuses to access boards without a session', async () => {
    useAuthStore().user = null;

    await expect(useBoardsStore().createBoard({title: 'Plans'})).rejects.toThrow(/session/);
    await expect(useBoardsStore().load()).rejects.toThrow(/session/);
  });
});
