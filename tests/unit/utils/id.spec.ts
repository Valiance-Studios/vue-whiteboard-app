import {afterEach, describe, expect, it, vi} from 'vite-plus/test';
import {createId} from '@/utils/id';

describe('createId', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('makes a version 4 UUID', () => {
    expect(createId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('makes a different id each time', () => {
    expect(new Set(Array.from({length: 100}, createId)).size).toBe(100);
  });

  it('works without crypto.randomUUID, as on a page served over plain HTTP', () => {
    vi.stubGlobal('crypto', {getRandomValues: crypto.getRandomValues.bind(crypto)});

    expect(createId()).toMatch(/^[0-9a-f-]{36}$/);
  });
});
