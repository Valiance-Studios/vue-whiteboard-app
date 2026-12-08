<template>
  <svg
    ref="svg"
    class="sketch-layer"
    :class="{'sketch-layer--active': active, [`sketch-layer--${tool}`]: active}"
    aria-hidden="true"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerCancel"
  >
    <!-- Strokes are in sketch units, 960 across the writing column, scaled to the column's width now. -->
    <g :transform="`scale(${scale})`">
      <path
        v-for="stroke in visibleStrokes"
        :key="stroke.id"
        class="sketch-layer__stroke"
        :data-ink="stroke.ink"
        :d="pathOf(stroke)"
        :fill="colorOf(stroke)"
      />
      <path
        v-if="liveStroke"
        :d="livePath"
        :fill="colorOf(liveStroke)"
      />
    </g>
  </svg>
</template>

<script lang="ts">
import type {MarkerInk} from '@/constants/markers';
import type {Stroke, StrokePoint} from '@/types/sketch';
import type {PanDelta} from '@/sketch/TouchPan';
import type {PropType, Raw} from 'vue';
import type {StrokeOptions} from 'perfect-freehand';

import {defineComponent, markRaw, toRaw} from 'vue';
import {getStroke} from 'perfect-freehand';
import {BOARD_SURFACE_WIDTH, STROKE_POINTS_MAX_LENGTH} from '@/constants/board';
import {markerColor} from '@/constants/markers';
import {TouchPan} from '@/sketch/TouchPan';
import {createId} from '@/utils/id';
import {fitPoints, strokeHitsPoint} from '@/utils/strokes';

export type SketchTool = 'pen' | 'eraser';

/** Each stroke's SVG path. Strokes never change once drawn, so a path is worked out once per stroke. */
const pathCache = new WeakMap<Stroke, string>();

/** How far from a stroke, in sketch units, the eraser still catches it. */
const ERASER_RADIUS = 10;

/** A marker's line: a pen's pressure varies its width; mouse and finger strokes vary a little with speed. */
function strokeOptions(pen: boolean, last: boolean): StrokeOptions {
  return {size: 7, thinning: pen ? 0.55 : 0.3, smoothing: 0.5, streamline: 0.4, simulatePressure: !pen, last};
}

/** An SVG path through the outline perfect-freehand gives, as quadratic curves between midpoints. */
function outlineToPath(outline: number[][]): string {
  if (outline.length < 2) {
    return '';
  }

  const [first, ...rest] = outline;
  const segments = rest.map((point, i) => {
    const previous = outline[i];

    return `${previous[0].toFixed(1)},${previous[1].toFixed(1)} ${((previous[0] + point[0]) / 2).toFixed(1)},${((previous[1] + point[1]) / 2).toFixed(1)}`;
  });

  return `M${first[0].toFixed(1)},${first[1].toFixed(1)} Q${segments.join(' ')} Z`;
}

interface Drawing {
  pointerId: number;
  pointerType: string;
  stroke: Stroke;
}

interface Erasing {
  pointerId: number;
  pointerType: string;
  erased: Stroke[];
}

/**
 * The sketch drawn over a board's writing. Strokes are kept in sketch units, `BOARD_SURFACE_WIDTH` across the
 * writing column, whose width is set in `em`, so they grow and shrink with the writing and stay on the words
 * they mark. While `active`, it takes the pointer: the pen draws a stroke per gesture, and the eraser removes
 * every stroke it touches. Fingers scroll the board instead (`pan`) when two are down, or when a pen has been
 * used, which also keeps a resting palm from drawing. Results are reported, not applied: the parent owns the strokes.
 *
 * - One pointer draws at a time. A pen coming down while a finger draws or erases takes over from it, dropping
 *   what the finger did, since the finger was most likely the hand holding the pen. Fingers that land while a pen
 *   draws are ignored, so a palm cannot scroll the board under the stroke.
 * - Touches on the layer never reach the browser's own gestures, which on iPadOS cancel a stroke when a palm and
 *   pen look like a pinch, or take a quick second stroke as a double tap.
 */
export default defineComponent({
  name: 'SketchLayer',

  props: {
    strokes: {
      type: Array as PropType<Stroke[]>,
      required: true,
    },
    active: {
      type: Boolean,
      required: true,
    },
    tool: {
      type: String as PropType<SketchTool>,
      required: true,
    },
    ink: {
      type: String as PropType<MarkerInk>,
      required: true,
    },
  },

  emits: {
    draw: (stroke: Stroke) => Boolean(stroke),
    erase: (strokes: Stroke[]) => strokes.length > 0,
    /** Fingers moved the board by this much, for the parent to scroll it. */
    pan: (delta: PanDelta) => Boolean(delta),
    /** A stroke or eraser sweep started (`true`) or ended, kept or not (`false`), so saving can wait for it. */
    stroking: (active: boolean) => typeof active === 'boolean',
  },

  data() {
    return {
      drawing: null as Drawing | null,
      erasing: null as Erasing | null,
      /** Once a pen has been used, the pen draws and fingers only scroll. */
      penSeen: false,
      /** Sketch units to CSS pixels, from the column's width now. */
      scale: 1,
      touchPan: markRaw(new TouchPan()) as Raw<TouchPan>,
      resizeObserver: null as Raw<ResizeObserver> | null,
      gestureBlocker: null as Raw<AbortController> | null,
    };
  },

  computed: {
    visibleStrokes(): Stroke[] {
      const erased = this.erasing?.erased;

      return erased ? this.strokes.filter((stroke) => !erased.includes(stroke)) : this.strokes;
    },

    /** Whether a stroke or eraser sweep is under way. */
    stroking(): boolean {
      return this.drawing !== null || this.erasing !== null;
    },

    liveStroke(): Stroke | null {
      return this.drawing?.stroke ?? null;
    },

    livePath(): string {
      const stroke = this.liveStroke;

      return stroke ? outlineToPath(getStroke(stroke.points, strokeOptions(stroke.pen, false))) : '';
    },
  },

  watch: {
    stroking(active: boolean): void {
      this.$emit('stroking', active);
    },
  },

  mounted(): void {
    const svg = this.$refs.svg as SVGSVGElement;
    this.resizeObserver = markRaw(new ResizeObserver(() => this.measure()));
    this.resizeObserver.observe(svg);
    this.measure();

    // `touch-action: none` stops scrolling and zooming, but not every gesture iPadOS watches touches for. Vue's
    // listeners are passive for touch events, so these are added by hand.
    this.gestureBlocker = markRaw(new AbortController());
    const blockGestures = (event: TouchEvent): void => {
      if (this.active) {
        event.preventDefault();
      }
    };
    const options = {signal: this.gestureBlocker.signal, passive: false};
    svg.addEventListener('touchstart', blockGestures, options);
    svg.addEventListener('touchmove', blockGestures, options);
  },

  beforeUnmount(): void {
    this.resizeObserver?.disconnect();
    this.gestureBlocker?.abort();
  },

  methods: {
    measure(): void {
      const width = (this.$refs.svg as SVGSVGElement | undefined)?.getBoundingClientRect().width;

      if (width) {
        this.scale = width / BOARD_SURFACE_WIDTH;
      }
    },

    pathOf(stroke: Stroke): string {
      // Keyed by the raw stroke, since Vue may hand the same stroke over as a reactive proxy.
      const raw = toRaw(stroke);
      let path = pathCache.get(raw);

      if (path === undefined) {
        path = outlineToPath(getStroke(raw.points, strokeOptions(raw.pen, true)));
        pathCache.set(raw, path);
      }

      return path;
    },

    colorOf(stroke: Stroke): string {
      return markerColor(stroke.ink);
    },

    /** The event's position on the writing column, in sketch units, whatever the column's size. */
    pointOf(event: PointerEvent): StrokePoint {
      const rect = (this.$refs.svg as SVGSVGElement).getBoundingClientRect();
      const toSurface = BOARD_SURFACE_WIDTH / rect.width;
      // A pen reports pressure; mouse and touch report a flat 0.5 while pressed.
      const pressure = event.pointerType === 'pen' ? Math.max(event.pressure, 0.05) : 0.5;

      return [(event.clientX - rect.left) * toSurface, (event.clientY - rect.top) * toSurface, pressure];
    },

    onPointerDown(event: PointerEvent): void {
      if (!this.active) {
        return;
      }

      if (event.pointerType === 'mouse' && event.button !== 0) {
        return;
      }

      event.preventDefault();

      const current = this.drawing?.pointerType ?? this.erasing?.pointerType;

      if (current === 'pen' || current === 'mouse') {
        return;
      }

      if (event.pointerType === 'pen') {
        this.penSeen = true;
        // Fingers already down, such as a palm landing just before the pen, stop scrolling the board.
        this.touchPan.clear();

        if (current === 'touch') {
          this.discard();
        }
      }

      (this.$refs.svg as SVGSVGElement).setPointerCapture(event.pointerId);

      if (event.pointerType === 'touch') {
        this.touchPan.down(event.pointerId, event.clientX, event.clientY);

        // A second finger turns a stroke just started into scrolling; after a pen, every finger scrolls.
        if (this.penSeen || this.touchPan.fingers > 1) {
          if (this.drawing?.pointerId !== undefined && this.touchPan.has(this.drawing.pointerId)) {
            this.cancelDrawing();
          }

          if (this.erasing && this.touchPan.has(this.erasing.pointerId)) {
            this.finishErasing();
          }

          return;
        }
      }

      if (this.tool === 'eraser') {
        this.erasing = {pointerId: event.pointerId, pointerType: event.pointerType, erased: []};
        this.eraseAt(event);
      } else {
        this.drawing = {
          pointerId: event.pointerId,
          pointerType: event.pointerType,
          stroke: {
            id: createId(),
            ink: this.ink,
            pen: event.pointerType === 'pen',
            points: [this.pointOf(event)],
            drawnAt: Date.now(),
          },
        };
      }
    },

    onPointerMove(event: PointerEvent): void {
      if (this.isPanning(event)) {
        const delta = this.touchPan.move(event.pointerId, event.clientX, event.clientY);

        if (delta.x !== 0 || delta.y !== 0) {
          this.$emit('pan', delta);
        }

        return;
      }

      // Fast movement is reported in fewer events than it happened in; the coalesced ones fill the gaps.
      const events = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [];
      const moves = events.length > 0 ? events : [event];

      if (this.drawing?.pointerId === event.pointerId) {
        this.drawing.stroke.points.push(...moves.map((move) => this.pointOf(move)));
      } else if (this.erasing?.pointerId === event.pointerId) {
        moves.forEach((move) => this.eraseAt(move));
      }
    },

    onPointerUp(event: PointerEvent): void {
      this.touchPan.up(event.pointerId);

      if (this.drawing?.pointerId === event.pointerId) {
        const {stroke} = this.drawing;
        this.drawing = null;
        this.$emit('draw', {...stroke, points: fitPoints(stroke.points, STROKE_POINTS_MAX_LENGTH)});
      } else if (this.erasing?.pointerId === event.pointerId) {
        this.finishErasing();
      }
    },

    /** The browser took the pointer, e.g. for a pinch-zoom: a half-drawn stroke is dropped, but erasing so far stands. */
    onPointerCancel(event: PointerEvent): void {
      this.touchPan.up(event.pointerId);

      if (this.drawing?.pointerId === event.pointerId) {
        this.cancelDrawing();
      } else if (this.erasing?.pointerId === event.pointerId) {
        this.finishErasing();
      }
    },

    /** Whether fingers are scrolling the board: two or more down, or any after a pen has been used. */
    isPanning(event: PointerEvent): boolean {
      return (
        this.touchPan.has(event.pointerId) &&
        (this.penSeen || this.touchPan.fingers > 1) &&
        this.drawing?.pointerId !== event.pointerId
      );
    },

    cancelDrawing(): void {
      this.drawing = null;
    },

    /** Drops what a finger is drawing or erasing, when a pen takes over from it. Nothing is reported. */
    discard(): void {
      this.drawing = null;
      this.erasing = null;
    },

    eraseAt(event: PointerEvent): void {
      const erasing = this.erasing;

      if (!erasing) {
        return;
      }

      const [x, y] = this.pointOf(event);

      for (const stroke of this.visibleStrokes) {
        if (strokeHitsPoint(stroke, [x, y], ERASER_RADIUS)) {
          erasing.erased.push(stroke);
        }
      }
    },

    finishErasing(): void {
      const erased = this.erasing?.erased ?? [];
      this.erasing = null;

      if (erased.length > 0) {
        this.$emit('erase', erased);
      }
    },
  },
});
</script>

<style lang="scss" scoped>
.sketch-layer {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  // Text mode: strokes show over the writing, but clicks go through to it.
  pointer-events: none;

  &--active {
    pointer-events: auto;
    // Fingers are handled here, drawing or scrolling the board. Pinch-zoom is off too: iPadOS reads a palm
    // resting beside the pen as a pinch, and cancels the stroke.
    touch-action: none;
  }

  &--pen {
    cursor: crosshair;
  }

  &--eraser {
    cursor: cell;
  }
}
</style>
