import {
  attachParts,
  findFeaturePart,
  footerValues,
  hasFeature,
  selectionScopeOf,
  type AnyFeaturePart,
  type CellApi,
  type ColumnView,
  type FooterApi,
  type HeaderApi,
  type HeaderCell,
  type NoPartApi,
  type Row,
  type Table,
} from "@lunarhue/table-core";
import { dynamic } from "@solidjs/web";
import { createComponent, createMemo, merge, NotReadyError, untrack, type Accessor, type Component, type Element as SolidElement } from "solid-js";
import { createSelectAll, type SelectionTable } from "./controls.js";
import { derived, type AnyTable } from "./store.js";
import { createRowState, createTableMeta } from "./table.js";

// Rendering: `<Cell>`, `<Header>` and `<Footer>` render the component a
// column names for the slot, or its value or label when it names none. The
// component gets one prop, an object of getters, so `props.cell.value` in its
// JSX follows the value and nothing else. A `selectable()` part, on the column
// (`parts: [...]`) or attached with `defineCell`, adds its getters and commands
// to cells and headers. No other part adds any.

export type { CellApi, FooterApi, HeaderApi, NoPartApi };

/**
 * Attaches feature parts to a cell, header or footer component, for every
 * column it renders in, and returns the component itself. Only `selectable()`
 * adds members: `defineCell(SelectCell, selectable())` gives a cell `selected`,
 * `canSelect` and `toggleSelected`, and a header `checked`, `indeterminate`
 * and `toggle`.
 * `<Footer>` reads no parts, and a custom feature's part adds nothing. Read a
 * custom feature's state with `createRowState` or `createCellState` instead.
 *
 * The parts are kept beside the component, which is never changed. A second
 * call on the same component replaces its parts everywhere. To give columns
 * different parts, wrap the component in a new function for each `defineCell`
 * call, or set `parts` on the column. A component that only shows its value
 * needs no `defineCell`.
 *
 * `withProps` returns a new component without the original's attached parts.
 * Call `defineCell` last, or put `parts` on the column.
 */
export function defineCell<C extends (props: never) => unknown>(Component: C, ...attached: readonly AnyFeaturePart[]): C {
  return attachParts(Component, attached);
}

/**
 * Binds some of a component's props: `withProps(DateCell, { format: "short" })`
 * is a component that takes the rest, and may still override the bound ones.
 * The props it is given stay reactive.
 */
export function withProps<TProps extends object, TBound extends Partial<TProps>, TResult>(
  Component: (props: TProps) => TResult,
  bound: TBound,
): (props: Omit<TProps, keyof TBound> & Partial<TBound>) => TResult {
  // Core's version spreads the props, which reads each getter once and freezes its value. `merge` keeps the getters.
  // The bound props fill in what `props` leaves out, which TypeScript can't follow through `Omit`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return (props) => Component(merge(bound, props) as unknown as TProps);
}

/** The slot component a column names, as Solid calls it. Columns type their slots `unknown`, since core knows no framework. */
const asComponent = <P extends object>(value: unknown): Component<P> | undefined =>
  // A column's slot holds a component when it holds a function.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  typeof value === "function" ? (value as Component<P>) : undefined;

/** JSON for an object, with nested bigints as strings, or empty when it has no JSON, as with a circular one. */
const json = (value: object): string => {
  try {
    // `stringify` gives undefined when `toJSON` does, which its type leaves out.
    const written: string | undefined = JSON.stringify(value, (_key, item: unknown) => (typeof item === "bigint" ? String(item) : item));
    return written ?? "";
  } catch (error) {
    // Solid throws this to wait for pending data in a store, so it has to get through.
    if (error instanceof NotReadyError) throw error;
    return "";
  }
};

/**
 * Text for a value: ISO for a date, JSON for other objects, and empty for
 * null, undefined, functions, invalid dates and objects with no JSON. Give
 * the column a cell component to show it otherwise. Bad data must not throw
 * here, since an uncaught error in a text binding stops every Solid root on
 * the page.
 */
const text = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") return String(value);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString();
  if (typeof value === "object" && value !== null) return json(value);
  return "";
};

/**
 * Renders reactive text. Solid inserts a function child as a text binding
 * that re-runs on its own; `Element` leaves functions out of its type.
 */
const textOf = (read: () => string): SolidElement =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  read as unknown as SolidElement;

/** Defines enumerable getters on `target`. */
const getters = (target: object, entries: Readonly<Record<string, () => unknown>>): void => {
  for (const key of Object.keys(entries)) {
    const get = entries[key];
    if (get) Object.defineProperty(target, key, { enumerable: true, get });
  }
};

/** Whether the table has selection. The feature named "selection" puts its API under that name. */
const isSelectionTable = (table: AnyTable): table is SelectionTable => hasFeature(table, "selection");

/** Whether the slot's table has selection. A memo, so switching between tables that both have it keeps the slot component mounted. */
const hasSelectionApi = (props: { readonly table: AnyTable }): Accessor<boolean> => derived(() => isSelectionTable(props.table));

/** The meta of the table in `props`, following a new table. */
const metaOf = (props: { readonly table: AnyTable }): Accessor<unknown> => {
  const current = derived(() => createTableMeta(props.table));
  return () => current()();
};

const isTrue = (part: unknown): boolean => part === true;

/** Props of `Cell`. */
export interface CellProps<TRow> {
  readonly table: Table<TRow>;
  readonly row: Row<TRow>;
  readonly column: ColumnView<TRow>;
}

/** The cell API for one component's parts. Getters read `props`, so it follows a new table, row or column. */
function cellApi(props: CellProps<unknown>, hasSelection: boolean): CellApi<unknown> {
  const api = {};
  getters(api, {
    value: () => props.column.column.getValue?.(props.row.original),
    row: () => props.row,
    column: () => props.column,
    table: () => props.table,
    meta: metaOf(props),
  });
  if (hasSelection) {
    // The memo owns the subscription, so a new table drops the old table's.
    const current = derived(() => createRowState(props.table, () => props.row.id, "selection", isTrue));
    const canSelect = () => isSelectionTable(props.table) && props.table.selection.canSelect(props.row.original);
    getters(api, { canSelect, selected: () => current()() && canSelect() });
    Object.defineProperty(api, "toggleSelected", {
      enumerable: true,
      value: () => {
        const { table, row } = untrack(() => ({ table: props.table, row: props.row }));
        if (isSelectionTable(table) && table.selection.canSelect(row.original)) table.selection.toggle(row.id);
      },
    });
  }
  // The getters above define every member of `CellApi`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return api as CellApi<unknown>;
}

const ValueCell = (props: { readonly cell: CellApi<unknown> }): SolidElement => textOf(() => text(props.cell.value));

/**
 * Renders the column's `cell` component for a row, or the value as text when
 * the column has none. An invalid date, or an object that can't be written as
 * JSON, renders empty. Pass the column from `createVisibleColumns` and the row
 * from `createTableRows`. A new table, row or column object updates the
 * cell in place; only a different component, or a table that gains or loses
 * the selection the cell uses, renders it again.
 */
export function Cell<TRow>(props: CellProps<TRow>): SolidElement {
  // The props are only read; `TRow` stays with the caller.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const own = props as unknown as CellProps<unknown>;
  const component = createMemo(() => own.column.column.cell);
  const columnParts = createMemo(() => own.column.column.parts);
  const canSelect = hasSelectionApi(own);
  // The API is made inside the slot, so it goes with the component and column parts.
  const Slot = dynamic(() => {
    const render = asComponent<{ readonly cell: CellApi<unknown> }>(component()) ?? ValueCell;
    const hasSelection = findFeaturePart("selection", columnParts(), render) !== undefined && canSelect();
    return () => createComponent(render, { cell: cellApi(own, hasSelection) });
  });
  return createComponent(Slot, {});
}

/** Props of `Header`. */
export interface HeaderProps<TRow> {
  readonly table: Table<TRow>;
  readonly header: HeaderCell<TRow>;
  /** The rows shown, for a select-all checkbox over the page. */
  readonly rows?: readonly Row<TRow>[];
  /** How many rows match in all, `view().totalCount`. A select-all with `"matching"` scope needs it to read as off once every matching row is deselected. */
  readonly totalCount?: number | undefined;
}

const noRows: readonly Row<unknown>[] = Object.freeze([]);

/** The header API for one component's parts. */
function headerApi(props: HeaderProps<unknown>, selectionPart: AnyFeaturePart | undefined): HeaderApi {
  const api = {};
  getters(api, {
    header: () => props.header,
    column: () => props.header.column,
    table: () => props.table,
    meta: metaOf(props),
  });
  if (selectionPart) {
    const options = { scope: selectionScopeOf(selectionPart), totalCount: () => props.totalCount };
    const current = derived(() => {
      const table: AnyTable = props.table;
      // A table without selection can arrive just before the slot renders again without these members.
      if (!isSelectionTable(table)) return undefined;
      return createSelectAll(table, () => props.rows ?? noRows, options);
    });
    const all = () => current()?.();
    getters(api, { checked: () => all()?.checked ?? false, indeterminate: () => all()?.indeterminate ?? false });
    Object.defineProperty(api, "toggle", { enumerable: true, value: () => untrack(all)?.toggle() });
  }
  // The getters above define every member of `HeaderApi`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return api as HeaderApi;
}

const LabelHeader = (props: { readonly header: HeaderApi }): SolidElement => textOf(() => props.header.header.label);

/**
 * Renders a header cell: the column's `header` component, or the label when
 * the column has none or the cell is over a group.
 */
export function Header<TRow>(props: HeaderProps<TRow>): SolidElement {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const own = props as unknown as HeaderProps<unknown>;
  const component = createMemo(() => own.header.column?.column.header);
  const columnParts = createMemo(() => own.header.column?.column.parts);
  const canSelect = hasSelectionApi(own);
  const Slot = dynamic(() => {
    const render = asComponent<{ readonly header: HeaderApi }>(component()) ?? LabelHeader;
    const selectionPart = canSelect() ? findFeaturePart("selection", columnParts(), render) : undefined;
    return () => createComponent(render, { header: headerApi(own, selectionPart) });
  });
  return createComponent(Slot, {});
}

/** Props of `Footer`. */
export interface FooterProps<TRow> {
  readonly table: Table<TRow>;
  readonly column: ColumnView<TRow>;
  /** The rows shown, whose values the footer sums up. */
  readonly rows: readonly Row<TRow>[];
}

/** Renders the column's `footer` component, or nothing when the column has none. */
export function Footer<TRow>(props: FooterProps<TRow>): SolidElement {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const own = props as unknown as FooterProps<unknown>;
  const component = createMemo(() => own.column.column.footer);
  const values: Accessor<readonly unknown[]> = createMemo(() => footerValues(own.column, own.rows));
  const api = {};
  getters(api, {
    column: () => own.column,
    rows: () => own.rows,
    values,
    table: () => own.table,
    meta: metaOf(own),
  });
  const Slot = dynamic(() => asComponent<{ readonly footer: object }>(component()));
  return createComponent(Slot, { footer: api });
}
