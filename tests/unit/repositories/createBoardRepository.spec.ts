import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {SAMPLE_BOARDS} from '@/demo/sampleBoards';
import {createBoardRepository, createSketchRepository, createUserSettingsRepository} from '@/repositories';
import {FirestoreBoardRepository} from '@/repositories/FirestoreBoardRepository';
import {FirestoreSketchRepository} from '@/repositories/FirestoreSketchRepository';
import {FirestoreUserSettingsRepository} from '@/repositories/FirestoreUserSettingsRepository';
import {LocalStorageBoardRepository} from '@/repositories/LocalStorageBoardRepository';
import {LocalStorageSketchRepository} from '@/repositories/LocalStorageSketchRepository';
import {LocalStorageUserSettingsRepository} from '@/repositories/LocalStorageUserSettingsRepository';

vi.mock('@/firebase', () => ({db: {}}));

describe('createBoardRepository', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('keeps demo boards in this browser', () => {
    const repository = createBoardRepository({
      uid: 'demo',
      kind: 'demo',
      displayName: 'Grace',
      email: null,
      photoURL: null,
    });

    expect(repository).toBeInstanceOf(LocalStorageBoardRepository);
  });

  it('starts a new demo visitor with the sample boards', async () => {
    const repository = createBoardRepository({
      uid: 'demo',
      kind: 'demo',
      displayName: 'Grace',
      email: null,
      photoURL: null,
    });

    expect((await repository.list()).map((board) => board.title)).toEqual(SAMPLE_BOARDS.map((board) => board.title));
  });

  it("keeps Google accounts' boards in Firestore", () => {
    const repository = createBoardRepository({
      uid: 'u1',
      kind: 'google',
      displayName: 'Ada',
      email: 'ada@example.com',
      photoURL: null,
    });

    expect(repository).toBeInstanceOf(FirestoreBoardRepository);
  });

  it('keeps strokes beside the boards: in this browser for demo mode, in Firestore otherwise', () => {
    expect(
      createSketchRepository({uid: 'demo', kind: 'demo', displayName: 'Grace', email: null, photoURL: null}),
    ).toBeInstanceOf(LocalStorageSketchRepository);
    expect(
      createSketchRepository({uid: 'u1', kind: 'google', displayName: 'Ada', email: 'ada@example.com', photoURL: null}),
    ).toBeInstanceOf(FirestoreSketchRepository);
  });
});

describe('createUserSettingsRepository', () => {
  it("keeps Google accounts' settings in Firestore", () => {
    const repository = createUserSettingsRepository({
      uid: 'u1',
      kind: 'google',
      displayName: 'Ada',
      email: 'ada@example.com',
      photoURL: null,
    });

    expect(repository).toBeInstanceOf(FirestoreUserSettingsRepository);
  });

  it('keeps demo settings in this browser', () => {
    const repository = createUserSettingsRepository({
      uid: 'demo',
      kind: 'demo',
      displayName: 'Grace',
      email: null,
      photoURL: null,
    });

    expect(repository).toBeInstanceOf(LocalStorageUserSettingsRepository);
  });

  it('keeps settings in this browser without a session', () => {
    expect(createUserSettingsRepository(null)).toBeInstanceOf(LocalStorageUserSettingsRepository);
  });
});
