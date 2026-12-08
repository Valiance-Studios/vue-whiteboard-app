import type {RouteLocationNormalized} from 'vue-router';

import {describe, expect, it} from 'vite-plus/test';
import {boardTransitionPair} from '@/router/boardTransition';
import {RouteName} from '@/router/routes';

function route(name: RouteName, id?: string): RouteLocationNormalized {
  return {name, params: id ? {id} : {}} as unknown as RouteLocationNormalized;
}

describe('boardTransitionPair', () => {
  it("morphs the opened card's preview into the sheet, leaving focus to the board's editor", () => {
    expect(boardTransitionPair(route(RouteName.Board, 'b1'), route(RouteName.BoardCollection))).toEqual({
      leaving: '.board-card[data-board-id="b1"] .board-card__board',
      entering: '.board-view__sheet',
      focus: null,
    });
  });

  it("morphs the sheet back into the board's card, then focuses the card's link", () => {
    expect(boardTransitionPair(route(RouteName.BoardCollection), route(RouteName.Board, 'b1'))).toEqual({
      leaving: '.board-view__sheet',
      entering: '.board-card[data-board-id="b1"] .board-card__board',
      focus: '.board-card[data-board-id="b1"] .board-card__title',
    });
  });

  it.each([
    ['one board to another', route(RouteName.Board, 'b2'), route(RouteName.Board, 'b1')],
    ['signing in', route(RouteName.BoardCollection), route(RouteName.Login)],
    ['signing out', route(RouteName.Login), route(RouteName.Board, 'b1')],
  ])('leaves %s alone', (_, to, from) => {
    expect(boardTransitionPair(to, from)).toBeNull();
  });
});
