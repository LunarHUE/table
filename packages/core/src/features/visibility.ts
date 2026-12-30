import type { HeaderCell } from "../column-pipeline.js";
import type { ColumnId, ColumnInfo, ColumnViewInfo, ColumnZone } from "../contract.js";
import { defineFeature, type FeatureApiContext } from "../feature.js";
import { fieldsOf, isFields, warnMalformed } from "../malformed.js";

// Two client-only column features. `visibility()` hides columns and nothing
// else. `columnLayout()` hides, orders, pins and sizes them, for a table
// with a column menu or resizable headers. Neither sends anything to the
// server or touches the rows: their writes have rows effect `"none"`, so
// the row pipeline and features like pagination never hear about them.
// Both drop ids of columns the table no longer has, so a layout saved in
// `localStorage` before a column was removed still loads. A field that is
// missing or has the wrong type counts as empty, with a development warning.

/** The hidden columns. */
export interface VisibilityState {
  readonly hidden: readonly ColumnId[];
}

/** The commands at `table.visibility`. */
export interface VisibilityApi {
  /** Hides a shown column, or shows a hidden one. */
  toggle(this: void, id: ColumnId): void;
  set(this: void, id: ColumnId, visible: boolean): void;
  /** Replaces the hidden list. */
  setHidden(this: void, hidden: readonly ColumnId[]): void;
  showAll(this: void): void;
  /** Goes back to the definition's default state, not to an `initialState` given when making the table. */
  reset(this: void): void;
}

/** The columns pinned to each side. A column in both lists is pinned to the start. */
export interface ColumnPinnedState {
  readonly start: readonly ColumnId[];
  readonly end: readonly ColumnId[];
}

/** A column layout, as an app would save it. */
export interface ColumnLayoutState {
  readonly hidden: readonly ColumnId[];
  /** Columns listed here come first, in this order. The rest follow in the order the table defines them. */
  readonly order: readonly ColumnId[];
  readonly pinned: ColumnPinnedState;
  /** Widths in pixels, by column id. */
  readonly sizes: Readonly<Record<string, number>>;
}

/** The commands at `table.columnLayout`. */
export interface ColumnLayoutApi {
  setVisible(this: void, id: ColumnId, visible: boolean): void;
  toggleVisible(this: void, id: ColumnId): void;
  showAll(this: void): void;
  /** Replaces the order list. Columns left out follow the listed ones. */
  setOrder(this: void, order: readonly ColumnId[]): void;
  /**
   * Moves a column so it shows at `toIndex` in `visibleColumns`, the shown
   * columns from the start zone through the end zone. This is the `order` of
   * the column a drop landed on.
   *
   * A column stays in its zone: a `toIndex` outside the zone clamps to the
   * zone's first or last slot. To move a column into another zone, `pin` it
   * there first, then move it. Hidden columns don't count toward `toIndex`
   * and keep their order, and so do columns in `omitColumns`. A hidden
   * column moves as if it were shown, so it shows at `toIndex` once shown
   * again. If its zone shows no columns, nothing changes.
   */
  moveColumn(this: void, id: ColumnId, toIndex: number): void;
  /** Pins a column to the start or the end, or unpins it with `"center"`. */
  pin(this: void, id: ColumnId, zone: ColumnZone): void;
  /** Sets a column's width in pixels. `undefined`, or a width that isn't a positive finite number, removes it. */
  setSize(this: void, id: ColumnId, width: number | undefined): void;
  /**
   * Replaces the whole layout in one write, as when loading a saved one.
   * Drops ids of columns the table doesn't have, and treats a missing or
   * wrong-typed field as empty.
   */
  replace(this: void, layout: ColumnLayoutState): void;
  /** Goes back to the definition's default state, not to an `initialState` given when making the table. */
  reset(this: void): void;
}

/** Whether a column is shown in `state`. Works for both features' state. */
export const isColumnVisible = (state: { readonly hidden: readonly string[] }, columnId: string): boolean =>
  !state.hidden.includes(columnId);

/**
 * A selector of whether one column is shown: `columnVisible("name")(state)`.
 * It takes the whole state of `visibility` or `columnLayout`. A column
 * subscription passes only that column's part, so don't use this as its
 * selector.
 */
export const columnVisible =
  (columnId: string) =>
  (state: { readonly hidden: readonly string[] }): boolean =>
    isColumnVisible(state, columnId);

const sizeVar = (columnId: string): string => `--col-${columnId}-size`;

/**
 * CSS custom properties for the columns' widths: `--col-<id>-size: <size>px`
 * for each column with a size. Put them on the table's container, as
 * `style={columnSizeVars(visibleColumns)}`, and have cells read
 * `var(--col-<id>-size)`, so a resize restyles one element and no cell reads
 * a width in JS.
 *
 * The name holds the column id as it is, with no CSS escaping, so use ids
 * made of letters, digits, `-` and `_`. For an id with a dot, colon or space,
 * your own CSS has to escape it, as in `var(--col-user\.name-size)`.
 * `pinStyle` doesn't escape ids, and neither does a `style` attribute rendered
 * on the server, so both break with such an id.
 */
export function columnSizeVars(columns: readonly ColumnViewInfo[]): Readonly<Record<string, string>> {
  const vars: Record<string, string> = {};
  for (const column of columns) {
    if (column.size !== undefined) vars[sizeVar(column.id)] = `${column.size}px`;
  }
  return Object.freeze(vars);
}

/** The CSS `pinStyle` returns. It fits the `style` prop in React and Solid. */
// A type and not an interface, since Solid's style type has an index signature, which an interface doesn't fit.
export type PinStyle = {
  readonly position?: "sticky";
  /** Set for the start zone. */
  readonly left?: string;
  /** Set for the end zone. */
  readonly right?: string;
};

/** What `pinStyle` takes besides the columns and the cell. */
export interface PinStyleOptions {
  /** The width in pixels of a column whose width variable isn't set. Defaults to 120. */
  readonly defaultWidth?: number | undefined;
}

const unpinned: PinStyle = Object.freeze({});

/**
 * The style that keeps a cell of a pinned column in place while the table
 * scrolls sideways: `position: sticky`, with the summed widths of the pinned
 * columns between the cell and the table's edge as `left` or `right`. Pass
 * the shown columns, and a column for a body cell or a header cell for a
 * `<th>`. A cell in the center zone gets no style, and neither does a group
 * cell over more than one zone, so make the header groups with `splitZones`.
 *
 * The widths are the variables `columnSizeVars` sets, read as
 * `var(--col-<id>-size, 120px)`. Changing one on the container, as a resize
 * preview does, moves every pinned cell without a render. Give the columns
 * the same widths, `defaultWidth` included, or the offsets won't match.
 * Column ids must be valid in a CSS custom property name.
 *
 * `left` holds the start zone, so this is for left-to-right tables.
 */
export function pinStyle(
  columns: readonly ColumnViewInfo[],
  target: ColumnViewInfo | Pick<HeaderCell, "columnIds" | "zone">,
  options?: PinStyleOptions,
): PinStyle {
  const { zone } = target;
  if (zone !== "start" && zone !== "end") return unpinned;
  const covered = "columnIds" in target ? target.columnIds : [target.id];
  const ids = columns.filter((column) => column.zone === zone).map((column) => column.id);
  const at = ids.findIndex((id) => covered.includes(id));
  if (at === -1) return unpinned;
  const between = zone === "start" ? ids.slice(0, at) : ids.slice(at + covered.length);
  const widths = between.map((id) => `var(${sizeVar(id)}, ${options?.defaultWidth ?? 120}px)`);
  const offset = widths.length === 0 ? "0px" : `calc(${widths.join(" + ")})`;
  return Object.freeze(zone === "start" ? { position: "sticky", left: offset } : { position: "sticky", right: offset });
}

const none: readonly ColumnId[] = Object.freeze([]);

const hasOwn = (object: object, key: string): boolean => Object.prototype.hasOwnProperty.call(object, key);

const validSize = (width: unknown): width is number => typeof width === "number" && Number.isFinite(width) && width > 0;

const columnIds = (columns: readonly ColumnInfo[]): ReadonlySet<string> => new Set(columns.map((column) => column.id));

// The items stay unchecked, since `keepKnown` keeps only ids of real columns.
const isIdList = (value: unknown): value is readonly ColumnId[] => Array.isArray(value);

/** `value` when it is a list. Otherwise an empty one, with `field` noted in `malformed`. */
const listOr = (value: unknown, field: string, malformed: string[]): readonly ColumnId[] => {
  if (isIdList(value)) return value;
  malformed.push(field);
  return none;
};

/** `ids` without unknown, duplicate or `skip`ped ids. Returns `ids` itself when nothing goes. */
const keepKnown = (ids: readonly ColumnId[], known: ReadonlySet<string>, skip?: ReadonlySet<string>): readonly ColumnId[] => {
  const seen = new Set<string>();
  const kept = ids.filter((id) => {
    if (!known.has(id) || seen.has(id) || skip?.has(id)) return false;
    seen.add(id);
    return true;
  });
  return kept.length === ids.length ? ids : kept;
};

/** `ids` with `id` in it when `include`, or without it. Returns `ids` itself when nothing changes. */
const withId = (ids: readonly ColumnId[], id: ColumnId, include: boolean): readonly ColumnId[] => {
  const has = ids.includes(id);
  if (has === include) return ids;
  return include ? [...ids, id] : ids.filter((item) => item !== id);
};

/** `columns` with the `hidden` ones set to not visible. Returns `columns` itself when nothing changes. */
const hide = (columns: readonly ColumnViewInfo[], hidden: readonly string[]): readonly ColumnViewInfo[] => {
  if (hidden.length === 0) return columns;
  const set = new Set(hidden);
  let changed = false;
  const next = columns.map((column) => {
    if (!column.visible || !set.has(column.id)) return column;
    changed = true;
    return { ...column, visible: false };
  });
  return changed ? next : columns;
};

const visibilityApi = (ctx: FeatureApiContext<"visibility", VisibilityState, void>): VisibilityApi => {
  // `visible` decides from the previous state, so a toggle on a controlled
  // slice reads the value React will hand the updater, not the last render's.
  const set = (id: ColumnId, visible: boolean | ((prev: VisibilityState) => boolean)) =>
    ctx.setState((prev) => {
      const show = typeof visible === "function" ? visible(prev) : visible;
      const hidden = withId(prev.hidden, id, !show);
      return hidden === prev.hidden ? prev : { hidden };
    });
  return {
    toggle: (id) => set(id, (prev) => !isColumnVisible(prev, id)),
    set: (id, visible) => set(id, visible),
    setHidden: (hidden) => ctx.setState({ hidden }),
    showAll: () => ctx.setState((prev) => (prev.hidden.length === 0 ? prev : { hidden: none })),
    reset: () => ctx.setState(ctx.initial),
  };
};

/**
 * Hides columns in the browser. Writes never re-run the row pipeline.
 *
 * Don't install it with `columnLayout`, which hides columns too. Each keeps
 * its own `hidden` list, and a column shows only when neither list has it.
 */
export const visibility = /* @__PURE__ */ defineFeature<"visibility", void, VisibilityState, VisibilityApi, never, readonly [], boolean>({
  name: "visibility",
  state: {
    initial: Object.freeze({ hidden: none }),
    keyed: "column",
    // A boolean, so hiding one column wakes that column's listeners only.
    keyedRead: isColumnVisible,
    rowsEffect: "none",
    normalize: (state, columns) => {
      const saved = fieldsOf(state);
      const malformed: string[] = [];
      const hidden = keepKnown(listOr(saved["hidden"], "hidden", malformed), columnIds(columns));
      warnMalformed("visibility", malformed);
      return hidden === saved["hidden"] ? state : { hidden };
    },
  },
  api: visibilityApi,
  columnStage: (columns, state) => hide(columns, state.hidden),
});

const noSizes: Readonly<Record<string, number>> = Object.freeze({});

const emptyLayout: ColumnLayoutState = Object.freeze({
  hidden: none,
  order: none,
  pinned: Object.freeze({ start: none, end: none }),
  sizes: noSizes,
});

/** The zone `state` pins a column to. */
const zoneOf = (state: ColumnLayoutState, columnId: string): ColumnZone =>
  state.pinned.start.includes(columnId) ? "start" : state.pinned.end.includes(columnId) ? "end" : "center";

/**
 * One column's slice of a layout, as a string: whether it shows, its zone
 * and its width. Equal strings are equal by `Object.is`, so a write wakes
 * only the columns whose slice changed. Order isn't in it: moving one
 * column shifts the others, so order is read from `getColumns()`.
 */
const layoutKey = (state: ColumnLayoutState, columnId: string): string => {
  const size = hasOwn(state.sizes, columnId) ? state.sizes[columnId] : undefined;
  return `${isColumnVisible(state, columnId) ? 1 : 0}:${zoneOf(state, columnId)}:${size ?? ""}`;
};

const normalizeLayout = (state: ColumnLayoutState, columns: readonly ColumnInfo[]): ColumnLayoutState => {
  const known = columnIds(columns);
  const saved = fieldsOf(state);
  const savedPins = fieldsOf(saved["pinned"]);
  const savedSizes = saved["sizes"];
  const malformed: string[] = [];
  const hidden = keepKnown(listOr(saved["hidden"], "hidden", malformed), known);
  const order = keepKnown(listOr(saved["order"], "order", malformed), known);
  const start = keepKnown(listOr(savedPins["start"], "pinned.start", malformed), known);
  const end = keepKnown(listOr(savedPins["end"], "pinned.end", malformed), known, new Set(start));
  if (!isFields(savedSizes)) malformed.push("sizes");
  warnMalformed("columnLayout", malformed);

  const kept: Record<string, number> = {};
  let sameSizes = isFields(savedSizes);
  for (const [id, size] of Object.entries(fieldsOf(savedSizes))) {
    if (known.has(id) && validSize(size)) kept[id] = size;
    else sameSizes = false;
  }
  const samePins = start === savedPins["start"] && end === savedPins["end"];
  if (hidden === saved["hidden"] && order === saved["order"] && samePins && sameSizes) return state;
  return { hidden, order, pinned: samePins ? state.pinned : { start, end }, sizes: sameSizes ? state.sizes : kept };
};

/** `columns` in layout order: those in `order` first, then the rest in the order they came. */
const inOrder = <C extends ColumnInfo>(columns: readonly C[], order: readonly string[]): readonly C[] => {
  if (order.length === 0) return columns;
  const byId = new Map(columns.map((column) => [column.id, column]));
  const listed = order.flatMap((id) => byId.get(id) ?? []);
  const placed = new Set(listed);
  return [...listed, ...columns.filter((column) => !placed.has(column))];
};

/**
 * The ids in each zone, hidden ones included, in the order `layoutColumns`
 * shows them. Skips ids the table doesn't have, so a write made before
 * `normalize` runs still lines up with the shown columns.
 */
const zoneIds = (columns: readonly ColumnInfo[], state: ColumnLayoutState): Readonly<Record<ColumnZone, readonly ColumnId[]>> => {
  const known = columnIds(columns);
  const start = keepKnown(state.pinned.start, known);
  const end = keepKnown(state.pinned.end, known, new Set(start));
  const pinned = new Set([...start, ...end]);
  const center = inOrder(columns, keepKnown(state.order, known))
    .map((column) => column.id)
    .filter((id) => !pinned.has(id));
  return { start, center, end };
};

/**
 * The layout with `id` moved to `toIndex` among the shown columns, kept in
 * its zone. Returns `state` itself when the column isn't in `present` or
 * the move changes nothing.
 *
 * `defined` has every column and `present` leaves out the omitted ones. The
 * move works on `defined`, since an omitted column missing from the new
 * lists would lose its place for good once the app stops omitting it.
 * `visible` holds the ids that show, since `state.hidden` misses the
 * columns other features hide.
 */
const moveInLayout = (
  defined: readonly ColumnInfo[],
  present: readonly ColumnInfo[],
  state: ColumnLayoutState,
  visible: ReadonlySet<string>,
  id: ColumnId,
  toIndex: number,
): ColumnLayoutState => {
  const presentIds = columnIds(present);
  if (!presentIds.has(id)) return state;
  const zones = zoneIds(defined, state);
  const zone = (["start", "center", "end"] as const).find((name) => zones[name].includes(id));
  if (zone === undefined) return state;
  const showing = (ids: readonly ColumnId[]) => ids.filter((other) => visible.has(other));
  const before =
    zone === "start" ? 0 : showing(zones.start).length + (zone === "end" ? showing(zones.center).length : 0);
  const ids = zones[zone];
  const others = ids.filter((other) => other !== id);
  const shown = showing(others);
  const last = shown[shown.length - 1];
  if (last === undefined) return state;
  const to = Math.max(0, Math.min(shown.length, (Math.trunc(toIndex) || 0) - before));
  if (visible.has(id) && showing(ids).indexOf(id) === to) return state;
  // Go in front of the shown column that will follow, or after the zone's last shown one.
  const anchor = shown[to];
  const at = anchor === undefined ? others.indexOf(last) + 1 : others.indexOf(anchor);
  const next = [...others.slice(0, at), id, ...others.slice(at)];
  if (next.every((other, i) => other === ids[i])) return state;

  if (zone === "start") return { ...state, pinned: { start: next, end: state.pinned.end } };
  if (zone === "end") return { ...state, pinned: { start: state.pinned.start, end: next } };
  // Pinned columns keep their slots in `order`, so unpinning one puts it back where it was.
  const pinned = new Set([...zones.start, ...zones.end]);
  let i = 0;
  const order = inOrder(defined, keepKnown(state.order, columnIds(defined))).map((column) =>
    pinned.has(column.id) ? column.id : (next[i++] ?? column.id),
  );
  return { ...state, order };
};

const layoutApi = (ctx: FeatureApiContext<"columnLayout", ColumnLayoutState, void>): ColumnLayoutApi => {
  const setVisible = (id: ColumnId, visible: boolean | ((prev: ColumnLayoutState) => boolean)) =>
    ctx.setState((prev) => {
      const show = typeof visible === "function" ? visible(prev) : visible;
      const hidden = withId(prev.hidden, id, !show);
      return hidden === prev.hidden ? prev : { ...prev, hidden };
    });
  return {
    setVisible: (id, visible) => setVisible(id, visible),
    toggleVisible: (id) => setVisible(id, (prev) => !isColumnVisible(prev, id)),
    showAll: () => ctx.setState((prev) => (prev.hidden.length === 0 ? prev : { ...prev, hidden: none })),
    setOrder: (order) => ctx.setState((prev) => ({ ...prev, order })),
    moveColumn: (id, toIndex) =>
      ctx.setState((prev) => {
        const present = ctx.columns();
        const visible = ctx.visibleColumns
          ? columnIds(ctx.visibleColumns(prev))
          : new Set(present.filter((c) => !prev.hidden.includes(c.id)).map((c) => c.id));
        return moveInLayout(ctx.definedColumns?.() ?? present, present, prev, visible, id, toIndex);
      }),
    pin: (id, zone) =>
      ctx.setState((prev) => {
        const start = withId(prev.pinned.start, id, zone === "start");
        const end = withId(prev.pinned.end, id, zone === "end");
        return start === prev.pinned.start && end === prev.pinned.end ? prev : { ...prev, pinned: { start, end } };
      }),
    setSize: (id, width) =>
      ctx.setState((prev) => {
        const had = hasOwn(prev.sizes, id);
        if (!validSize(width)) {
          if (!had) return prev;
          const sizes = { ...prev.sizes };
          delete sizes[id];
          return { ...prev, sizes };
        }
        return had && prev.sizes[id] === width ? prev : { ...prev, sizes: { ...prev.sizes, [id]: width } };
      }),
    replace: (layout) => ctx.setState(layout),
    reset: () => ctx.setState(ctx.initial),
  };
};

/**
 * Orders, hides, pins and sizes the columns. Pinned columns come first in
 * their zone's list order, so `pinned.start` is the order of the start
 * zone. Returns `columns` itself when nothing changes, and keeps each
 * unchanged column object.
 */
const layoutColumns = (columns: readonly ColumnViewInfo[], state: ColumnLayoutState): readonly ColumnViewInfo[] => {
  const { pinned } = state;
  const byId = new Map(columns.map((column) => [column.id, column]));
  const start = new Set(pinned.start);
  const end = new Set(pinned.end);
  const hidden = new Set(state.hidden);
  const sequence = [
    ...pinned.start.flatMap((id) => byId.get(id) ?? []),
    ...inOrder(columns, state.order).filter((column) => !start.has(column.id) && !end.has(column.id)),
    ...pinned.end.flatMap((id) => (start.has(id) ? [] : (byId.get(id) ?? []))),
  ];
  let changed = false;
  const next = sequence.map((column, i): ColumnViewInfo => {
    const { id } = column;
    const visible = column.visible && !hidden.has(id);
    const zone: ColumnZone = start.has(id) ? "start" : end.has(id) ? "end" : column.zone;
    const size = hasOwn(state.sizes, id) ? state.sizes[id] : column.size;
    if (column !== columns[i]) changed = true;
    if (visible === column.visible && zone === column.zone && size === column.size) return column;
    changed = true;
    return size === undefined ? { ...column, visible, zone } : { ...column, visible, zone, size };
  });
  return changed ? next : columns;
};

/**
 * A full column layout: hidden columns, order, start and end pinning, and
 * widths. Writes never re-run the row pipeline.
 *
 * It replaces `visibility`, so don't install both. With both, `setVisible`
 * and `showAll` here can't show a column that `visibility` hides.
 */
export const columnLayout = /* @__PURE__ */ defineFeature<"columnLayout", void, ColumnLayoutState, ColumnLayoutApi, never, readonly [], string>({
  name: "columnLayout",
  state: {
    initial: emptyLayout,
    keyed: "column",
    keyedRead: layoutKey,
    rowsEffect: "none",
    normalize: normalizeLayout,
  },
  api: layoutApi,
  columnStage: layoutColumns,
});

/** The feature `visibility()` makes. */
export type VisibilityFeature = ReturnType<typeof visibility>;
/** The feature `columnLayout()` makes. */
export type ColumnLayoutFeature = ReturnType<typeof columnLayout>;
