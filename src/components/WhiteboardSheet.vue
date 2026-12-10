<template>
  <div
    class="whiteboard-sheet"
    :class="{'whiteboard-sheet--fullscreen': fullscreen, 'whiteboard-sheet--sketching': mode === 'sketch'}"
    :style="{'--marker-color': inkColor}"
  >
    <div class="whiteboard-sheet__board">
      <v-btn
        class="whiteboard-sheet__fullscreen-toggle"
        :icon="fullscreen ? 'mdi-fullscreen-exit' : 'mdi-fullscreen'"
        :aria-label="fullscreenLabel"
        :title="fullscreenLabel"
        variant="text"
        density="comfortable"
        color="#2c3440"
        @mousedown.prevent
        @click="toggleFullscreen"
      />
      <div
        ref="writing"
        class="whiteboard-sheet__writing"
        :class="{'whiteboard-sheet__writing--sketched': sketchedLayout}"
      >
        <div
          class="whiteboard-sheet__surface"
          :style="surfaceStyle"
        >
          <editor-content
            v-if="editor"
            :editor="editor"
          />
          <!-- Hidden until the marker font has loaded, since a fallback font wraps the writing differently. -->
          <sketch-layer
            v-if="sketchedLayout"
            v-show="fontLoaded"
            :strokes="strokeList"
            :active="mode === 'sketch'"
            :tool="tool"
            :ink="ink"
            @draw="draw"
            @erase="erase"
            @pan="pan"
            @stroking="$emit('stroking', $event)"
          />
        </div>
      </div>
    </div>

    <marker-tray
      :ink="ink"
      :custom-color="customColor"
      :mode="mode"
      :tool="tool"
      :can-undo="canUndo"
      :can-redo="canRedo"
      @pick="pickMarker"
      @custom-color-input="applyCustomColor"
      @color-panel-close="finishCustomColor"
      @mode="setMode"
      @tool="tool = $event"
      @undo="undo"
      @redo="redo"
    />
  </div>
</template>

<script lang="ts">
import type {BoardMode} from '@/components/MarkerTray.vue';
import type {SketchTool} from '@/components/SketchLayer.vue';
import type {MarkerInk} from '@/constants/markers';
import type {SketchChange} from '@/sketch/SketchHistory';
import type {PanDelta} from '@/sketch/TouchPan';
import type {BoardWriting} from '@/types/board';
import type {Stroke} from '@/types/sketch';
import type {HexColor} from '@/utils/color';
import type {CSSProperties, PropType, Raw} from 'vue';

import {defineComponent, markRaw} from 'vue';
import {Editor, EditorContent} from '@tiptap/vue-3';
import MarkerTray from '@/components/MarkerTray.vue';
import SketchLayer from '@/components/SketchLayer.vue';
import {DEFAULT_INK, markerColor} from '@/constants/markers';
import {boardExtensions, fromEditorDoc, toEditorContent} from '@/editor';
import {SketchHistory} from '@/sketch/SketchHistory';
import {isHexColor} from '@/utils/color';
import {sketchBottom} from '@/utils/strokes';

/**
 * Leaving browser full screen this soon after entering was not the user's doing: iPad Safari drops out
 * as soon as an editable element has focus, and the board's editor always does.
 */
const FORCED_FULLSCREEN_EXIT_MS = 1000;

/** Matches a device whose main input is a finger, so it relies on an on-screen keyboard. */
const TOUCH_SCREEN_QUERY = '(pointer: coarse)';

/** Room left under the lowest stroke, in sketch units, so there is always somewhere to carry on sketching. */
const SKETCH_MARGIN = 120;

/** The bundled marker font, which sketched boards wait for before showing strokes. */
const MARKER_FONT = '1em "Caveat Brush"';

/** Whether a key press is a sketch undo (Ctrl or Cmd+Z) or redo (with Shift, or Ctrl+Y). */
function historyKey(event: KeyboardEvent): 'undo' | 'redo' | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) {
    return null;
  }

  const key = event.key.toLowerCase();

  if (key === 'z') {
    return event.shiftKey ? 'redo' : 'undo';
  }

  return key === 'y' && !event.shiftKey ? 'redo' : null;
}

/** Whether typing in this element should keep its own undo, such as the title field or the RGB marker's hex field. */
function isTextField(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea'));
}

/**
 * The board's writing surface, the sketch drawn over it, and its marker tray. `writing` and `strokes` are only
 * read when the sheet is created; give the sheet a new `key` to show a different board. Changes are reported
 * for the parent to save: `change` for the writing, `sketch` for strokes added and removed.
 *
 * The text size follows the board's width. A board without strokes reflows its writing to that width, at 24px or
 * more. Once it has strokes, or while sketching, the writing is laid out in a column `40em` wide, so it wraps at the same
 * places on every screen and the strokes stay on the words they mark.
 */
export default defineComponent({
  name: 'WhiteboardSheet',

  components: {
    EditorContent,
    MarkerTray,
    SketchLayer,
  },

  props: {
    writing: {
      type: Object as PropType<BoardWriting>,
      required: true,
    },
    strokes: {
      type: Array as PropType<Stroke[]>,
      required: true,
    },
    /** The user's saved RGB marker color. A new color is only reported once they are done choosing it. */
    customMarkerColor: {
      type: String as PropType<HexColor>,
      required: true,
    },
  },

  emits: {
    change: (writing: BoardWriting) => Boolean(writing),
    customMarkerColorChange: (color: HexColor) => Boolean(color),
    /** Strokes to save, and how many the board now has. */
    sketch: (changes: SketchChange[], strokeCount: number) => changes.length > 0 && strokeCount >= 0,
    /** A stroke or eraser sweep started or ended, so the parent can hold off saving until the pen lifts. */
    stroking: (active: boolean) => typeof active === 'boolean',
  },

  data() {
    return {
      // Set with `markRaw`, so Vue does not wrap the editor and its ProseMirror state in reactive proxies.
      editor: null as Raw<Editor> | null,
      ink: DEFAULT_INK as MarkerInk,
      customColor: this.customMarkerColor,
      fullscreen: false,
      /** When the browser last entered full screen, in epoch ms. */
      fullscreenEnteredAt: 0,
      mode: 'text' as BoardMode,
      tool: 'pen' as SketchTool,
      /** The strokes on the board now, oldest first. */
      strokeList: [...this.strokes],
      history: markRaw(new SketchHistory()) as Raw<SketchHistory>,
      /** Bumped when the history changes, since it is not reactive itself. */
      historyVersion: 0,
      fontLoaded: false,
    };
  },

  computed: {
    inkColor(): string {
      return markerColor(this.ink);
    },

    fullscreenLabel(): string {
      return this.fullscreen ? 'Exit full screen' : 'Enter full screen';
    },

    sketchedLayout(): boolean {
      return this.mode === 'sketch' || this.strokeList.length > 0;
    },

    surfaceStyle(): CSSProperties {
      return this.sketchedLayout ? {'--sketch-bottom': sketchBottom(this.strokeList) + SKETCH_MARGIN} : {};
    },

    canUndo(): boolean {
      void this.historyVersion;

      return this.history.canUndo;
    },

    canRedo(): boolean {
      void this.historyVersion;

      return this.history.canRedo;
    },
  },

  watch: {
    // The saved color can arrive after the sheet is created, since settings load separately from the board.
    customMarkerColor(color: HexColor): void {
      if (color !== this.customColor) {
        this.applyCustomColor(color);
      }
    },
  },

  mounted(): void {
    document.addEventListener('fullscreenchange', this.onFullscreenChange);
    document.addEventListener('keydown', this.onKeyDown);
    void this.loadMarkerFont();
    this.editor = markRaw(
      new Editor({
        extensions: boardExtensions(),
        content: toEditorContent(this.writing),
        autofocus: 'end',
        editorProps: {
          attributes: {
            'role': 'textbox',
            'aria-multiline': 'true',
            'aria-label': 'Board content',
          },
        },
        onUpdate: ({editor}) => {
          this.$emit('change', fromEditorDoc(editor.state.doc));
        },
      }),
    );
  },

  beforeUnmount(): void {
    document.removeEventListener('fullscreenchange', this.onFullscreenChange);
    document.removeEventListener('keydown', this.onKeyDown);
    void this.leaveBrowserFullscreen();
    // Leaving with the panel still open, e.g. with the browser's back button.
    this.saveCustomColor();
    this.editor?.destroy();
  },

  methods: {
    /**
     * Covers the page with the sheet, and asks the browser to take the page full screen. The page rather
     * than the sheet, because the color panel renders outside the sheet, where a full-screen sheet would hide it.
     * Without browser support, or if the browser refuses, the sheet still fills the window.
     */
    async toggleFullscreen(): Promise<void> {
      this.fullscreen = !this.fullscreen;

      try {
        if (this.fullscreen) {
          await document.documentElement.requestFullscreen?.();
        } else {
          await this.leaveBrowserFullscreen();
        }
      } catch (error) {
        console.warn("Could not change the browser's full-screen mode", error);
      }
    },

    async leaveBrowserFullscreen(): Promise<void> {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    },

    /**
     * The browser can leave full screen by itself, e.g. on Escape, which ends the sheet's full screen too.
     * If the browser forced the exit, the sheet stays filling the window, as it does without browser support.
     */
    onFullscreenChange(): void {
      if (document.fullscreenElement) {
        this.fullscreenEnteredAt = Date.now();
      } else if (Date.now() - this.fullscreenEnteredAt >= FORCED_FULLSCREEN_EXIT_MS) {
        this.fullscreen = false;
      }
    },

    /** Waits for the marker font, which sketched boards need before their strokes line up with the writing. */
    async loadMarkerFont(): Promise<void> {
      try {
        await document.fonts?.load(MARKER_FONT);
      } catch (error) {
        console.warn('Could not load the marker font', error);
      } finally {
        this.fontLoaded = true;
      }
    },

    /** In sketch mode the marker only colors new strokes; the writing is left alone. */
    pickMarker(ink: MarkerInk): void {
      this.ink = ink;

      if (this.mode === 'text') {
        this.returnCaretToBoard();
        this.editor?.commands.setInk(ink);
      }
    },

    /** In sketch mode the writing cannot be edited, so pointers and taps go to the sketch. */
    setMode(mode: BoardMode): void {
      this.mode = mode;
      this.editor?.setEditable(mode === 'text');

      if (mode === 'text') {
        this.returnCaretToBoard();
      }
    },

    draw(stroke: Stroke): void {
      this.apply(this.history.record({type: 'draw', stroke}));
    },

    erase(strokes: Stroke[]): void {
      this.apply(this.history.record({type: 'erase', strokes}));
    },

    undo(): void {
      this.apply(this.history.undo());
    },

    redo(): void {
      this.apply(this.history.redo());
    },

    /** Shows the changes, and reports them for saving. */
    apply(changes: SketchChange[]): void {
      this.historyVersion++;

      if (changes.length === 0) {
        return;
      }

      for (const change of changes) {
        if (change.type === 'add') {
          // Kept in drawing order, so a restored stroke goes back beneath the ones drawn after it.
          const index = this.strokeList.findIndex((stroke) => stroke.drawnAt > change.stroke.drawnAt);
          this.strokeList.splice(index === -1 ? this.strokeList.length : index, 0, change.stroke);
        } else {
          this.strokeList = this.strokeList.filter((stroke) => stroke.id !== change.stroke.id);
        }
      }

      this.$emit('sketch', changes, this.strokeList.length);
    },

    /** Fingers scroll the board while sketching, the way the writing moves under them. */
    pan(delta: PanDelta): void {
      const writing = this.$refs.writing as HTMLElement;
      writing.scrollLeft -= delta.x;
      writing.scrollTop -= delta.y;
    },

    /** Undo and redo for sketches, in sketch mode, unless typing in a field that has its own. */
    onKeyDown(event: KeyboardEvent): void {
      const action = this.mode === 'sketch' && !isTextField(event.target) ? historyKey(event) : null;

      if (action) {
        event.preventDefault();
        this[action]();
      }
    },

    /**
     * Lets the user carry on writing after using the tray, except on touch screens, where focusing the
     * editor would bring back an on-screen keyboard they closed. Tapping the board brings it up when wanted.
     */
    returnCaretToBoard(): void {
      if (!window.matchMedia(TOUCH_SCREEN_QUERY).matches) {
        this.editor?.commands.focus();
      }
    },

    /** Changes the RGB marker's color, leaving focus alone. If it is in hand, the selected text and whatever is written next take the new color. */
    applyCustomColor(color: HexColor): void {
      this.customColor = color;

      if (isHexColor(this.ink)) {
        this.ink = color;

        if (this.mode === 'text') {
          this.editor?.commands.setInk(color);
        }
      }
    },

    finishCustomColor(): void {
      this.saveCustomColor();

      if (this.mode === 'text') {
        this.returnCaretToBoard();
      }
    },

    saveCustomColor(): void {
      if (this.customColor !== this.customMarkerColor) {
        this.$emit('customMarkerColorChange', this.customColor);
      }
    },
  },
});
</script>

<style lang="scss" scoped>
@use '@/styles/board';

// A sketched board's writing column, in em: 40em is `BOARD_SURFACE_WIDTH` (960) sketch units, 24 to the em.
$sketch-column-em: 40;
$sketch-units-per-em: 24;

// Fills the height its parent gives it. The frame and tray stay put; only the writing scrolls.
.whiteboard-sheet {
  display: flex;
  flex-direction: column;

  // Above the app bar, and below Vuetify's overlays, so the color panel still opens over it.
  &--fullscreen {
    position: fixed;
    inset: 0;
    z-index: 1100;
    background: #fff;
  }

  // Drawing is all presses and drags, which iPadOS would otherwise read as selecting the writing under the
  // sketch, or as holding to open the callout menu. The tray is left alone, for its hex field.
  &--sketching &__board {
    -webkit-user-select: none;
    user-select: none;
    -webkit-touch-callout: none;
  }

  &--fullscreen &__board,
  &--fullscreen :deep(.marker-tray) {
    border-radius: 0;
  }

  &__fullscreen-toggle {
    position: absolute;
    top: 8px;
    right: 12px;
    z-index: 1;
  }

  &__board {
    @include board.surface(12px);

    // The tray forms the bottom of the frame.
    border-bottom-width: 0;
    border-radius: 12px 12px 0 0;
    position: relative;
    display: flex;
    flex: 1 1 auto;
    min-height: 0;

    // The sheen left on a board that has been wiped clean. On the frame, so it stays put while the writing scrolls.
    &::before {
      content: '';
      position: absolute;
      inset: 0;
      background: linear-gradient(104deg, rgb(255 255 255 / 80%) 0%, rgb(255 255 255 / 0%) 45%);
      pointer-events: none;
    }
  }

  // Positioned so the writing sits above the sheen. A column, so the editor can stretch to fill it.
  &__writing {
    position: relative;
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    // Wider on the right, so the first line stops short of the full-screen button.
    padding: 16px 56px 28px 28px;
    overflow-y: auto;
    // The text size follows this width.
    container-type: inline-size;

    // A sketched board's column can be wider than the frame on a phone: it scrolls both ways, in any
    // direction at once where the browser allows, without scrolling the page at the ends.
    &--sketched {
      overflow-x: auto;
      overscroll-behavior: contain;
      scroll-axis-lock: none;
    }
  }

  // Stretched to the bottom of the board, as is the editor inside, so clicking anywhere on it puts the caret in the writing.
  &__surface,
  &__surface > :deep(div:first-child) {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
  }

  // Positioned so the sketch layer covers it exactly. The text size scales with the board, 1/40 of its width
  // whether or not it is sketched, so on a wide board switching to the sketched layout keeps its size and nearly
  // all of its line breaks. Writing that reflows stops shrinking at 24px. 2.49cqi is just under 1/40 of the width,
  // so rounding cannot add a scrollbar.
  &__surface {
    position: relative;
    font-size: max(1.5rem, 2.49cqi);
  }

  // A column 40em wide, filling the board. Everything inside is in em, so the lines hold the same words at any
  // size. Its text shrinks below 24px to keep the column on the board, stopping at 15px (or the user's larger text
  // setting) on phones, where the column then scrolls sideways.
  &__writing--sketched &__surface {
    width: #{$sketch-column-em}em;
    // Tall enough for the lowest stroke, which may be below the writing.
    min-height: calc(var(--sketch-bottom) * 1em / #{$sketch-units-per-em});
    font-size: max(0.9375rem, 2.49cqi);
  }

  :deep(.ProseMirror) {
    flex: 1 0 auto;
    font-family: board.$marker-font;
    // The surface's size. 24px text on 40px lines at a sketched column's full 960 units.
    font-size: 1em;
    line-height: calc(40 / 24);
    // Until the marker font loads, the fallback takes up about the same room.
    font-size-adjust: from-font;
    color: var(--marker-color);
    caret-color: var(--marker-color);
    outline: none;
    white-space: pre-wrap;
    overflow-wrap: break-word;

    p {
      margin: 0;
    }

    &[contenteditable='false'] {
      caret-color: transparent;
    }

    p.is-editor-empty:first-child::before {
      content: attr(data-placeholder);
      float: left;
      height: 0;
      opacity: 0.35;
      pointer-events: none;
    }
  }
}
</style>
