// The ./a11y entry: props and handlers for accessible table markup. They name
// DOM attributes and events, so they stay out of the main entry and core.
import { columnSizeVars, type ColumnLayoutApi, type ColumnViewInfo } from "@lunarhue/table-core";
import { createSignal, getOwner, onCleanup, type Accessor } from "solid-js";
import { derived, storeOf, type AnyTable } from "./store.js";

/** A table with `columnLayout()`. */
export type ColumnLayoutTable = AnyTable & { readonly columnLayout: ColumnLayoutApi };

/** What `createColumnResize` takes besides the table. Each option is read when it's needed, so a getter stays reactive. */
export interface ColumnResizeOptions {
  /** The narrowest width in pixels. Default 40. */
  readonly min?: number;
  /** The widest width in pixels. Default 1000. `Infinity` removes the limit. */
  readonly max?: number;
  /** How many pixels one arrow key press adds or removes. Default 10. */
  readonly step?: number;
  /**
   * The width in pixels of a column nobody has sized yet. Default 150. Use
   * the fallback your CSS has in `var(--col-<id>-size, 150px)`, or the first
   * drag of a column jumps.
   */
  readonly defaultSize?: number;
}

/** Props for a column's resize handle, to spread on an element such as a `<span>`. */
export interface ResizeHandleProps {
  readonly role: "separator";
  readonly tabindex: 0;
  readonly "aria-label": string;
  readonly "aria-orientation": "vertical";
  readonly "aria-valuemin": number;
  /** Left out when `max` is `Infinity`. */
  readonly "aria-valuemax": number | undefined;
  /** The width on screen, which during a drag is the preview. */
  readonly "aria-valuenow": number;
  /** Without it, the browser takes a touch drag for scrolling and cancels it. */
  readonly style: { readonly "touch-action": "none" };
  readonly onPointerDown: (event: PointerEvent & { readonly currentTarget: HTMLElement }) => void;
  readonly onKeyDown: (event: KeyboardEvent & { readonly currentTarget: HTMLElement }) => void;
}

/** What `createColumnResize` returns. */
export interface ColumnResize {
  /**
   * The dragged column's width as `--col-<id>-size`, or no properties when
   * nothing is dragged. Spread it after `columnSizeVars(columns())`.
   */
  readonly previewVars: Accessor<Readonly<Record<string, string>>>;
  /** Props for `column`'s handle. Call it in JSX, so `aria-valuenow` follows the width. */
  readonly handleProps: (column: ColumnViewInfo) => ResizeHandleProps;
}

/** 1 where dragging right widens a column, -1 in right-to-left text, where its end edge is on the left. */
const growth = (handle: HTMLElement): 1 | -1 => (getComputedStyle(handle).direction === "rtl" ? -1 : 1);

/**
 * Resize handles for the columns of a table with `columnLayout()`. A drag
 * changes only `previewVars()`, and releasing the pointer calls
 * `columnLayout.setSize` once. A cancelled drag goes back to the width before
 * it. On a focused handle, the left and right arrow keys change the width by
 * `step` and Home sets it to `min`.
 *
 * ```tsx
 * const resize = createColumnResize(table, { min: 60, max: 400 });
 * <div style={{ ...columnSizeVars(columns()), ...resize.previewVars() }}>
 *   <span {...resize.handleProps(column())} />
 * </div>
 * ```
 *
 * The handle's `aria-label` is "Resize" and the column's label. Set your own
 * after the spread to change or translate it.
 */
export function createColumnResize(table: ColumnLayoutTable, options: ColumnResizeOptions = {}): ColumnResize {
  const store = storeOf(table);
  // The width has its own signal, so a drag step wakes the dragged column's handle and not the others.
  const [dragged, setDragged] = createSignal<ColumnViewInfo | undefined>(undefined);
  const [preview, setPreview] = createSignal(0);
  let drag: AbortController | undefined;

  // `setSize` takes a width that isn't positive as a request to remove it.
  const min = (): number => Math.max(1, options.min ?? 40);
  const max = (): number => options.max ?? 1000;
  const clamp = (width: number): number => Math.max(min(), Math.min(max(), Math.round(width)));
  const sizeOf = (column: ColumnViewInfo | undefined): number => column?.size ?? options.defaultSize ?? 150;
  // Handlers ask the store, since `column` lags behind writes Solid hasn't flushed.
  const currentSize = (id: string): number => sizeOf(store.getColumns().allColumns.find((column) => column.id === id));

  const endDrag = (): void => {
    drag?.abort();
    drag = undefined;
  };
  if (getOwner() !== null) onCleanup(endDrag);
  const stop = (): void => {
    endDrag();
    setDragged(undefined);
  };

  const startDrag = (event: PointerEvent & { readonly currentTarget: HTMLElement }, column: ColumnViewInfo): void => {
    if (event.button !== 0 || drag) return;
    // Keeps the drag from selecting text.
    event.preventDefault();
    const handle = event.currentTarget;
    const { pointerId, clientX: startX } = event;
    const start = currentSize(column.id);
    const direction = growth(handle);
    let width = start;
    handle.setPointerCapture(pointerId);
    drag = new AbortController();
    const { signal } = drag;

    const listen = (type: "pointermove" | "pointerup" | "pointercancel" | "lostpointercapture", run: (event: PointerEvent) => void) =>
      // A handle removed during the drag loses its capture at the document, so listen there.
      handle.ownerDocument.addEventListener(type, (next) => next.pointerId === pointerId && run(next), { capture: true, signal });
    listen("pointermove", (next) => {
      width = clamp(start + (next.clientX - startX) * direction);
      setPreview(width);
      setDragged(column);
    });
    listen("pointerup", () => {
      stop();
      if (width !== start) table.columnLayout.setSize(column.id, width);
    });
    listen("pointercancel", stop);
    listen("lostpointercapture", stop);
  };

  const pressKey = (event: KeyboardEvent & { readonly currentTarget: HTMLElement }, id: string): void => {
    if (drag || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const size = currentSize(id);
    const step = (options.step ?? 10) * growth(event.currentTarget);
    let next: number;
    if (event.key === "ArrowLeft") next = size - step;
    else if (event.key === "ArrowRight") next = size + step;
    else if (event.key === "Home") next = min();
    else return;
    // The keys would scroll the page or the table.
    event.preventDefault();
    const width = clamp(next);
    if (width !== size) table.columnLayout.setSize(id, width);
  };

  return {
    previewVars: derived(() => {
      const column = dragged();
      return columnSizeVars(column ? [{ ...column, size: preview() }] : []);
    }),
    handleProps: (column) => ({
      role: "separator",
      tabindex: 0,
      "aria-label": `Resize ${column.label ?? column.id}`,
      "aria-orientation": "vertical",
      "aria-valuemin": min(),
      "aria-valuemax": Number.isFinite(max()) ? max() : undefined,
      "aria-valuenow": dragged()?.id === column.id ? preview() : sizeOf(column),
      style: { "touch-action": "none" },
      onPointerDown: (event) => startDrag(event, column),
      onKeyDown: (event) => pressKey(event, column.id),
    }),
  };
}
