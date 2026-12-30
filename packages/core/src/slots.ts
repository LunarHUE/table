import type { AnyColumn, Column, TableMeta } from "./column.js";
import type { ColumnView, HeaderCell } from "./column-pipeline.js";
import type { Table, TableDef } from "./define-table.js";
import type { AnyFeature, AnyFeaturePart } from "./feature.js";
import type { SelectionCellApi, SelectionHeaderApi, SelectionScope } from "./features/selection.js";
import type { Row } from "./row-pipeline.js";

// Shared slot types and feature-part attachment helpers used by both the
// React and Solid adapters so cell, header and footer APIs stay identical
// across frameworks. Nothing here imports any framework or touches properties
// on components, so React Server Component client references pass through
// untouched.

/** No part API: what a slot component gets when it has no feature parts. */
// oxlint-disable-next-line typescript/no-generated-empty-object-type
export type NoPartApi = Record<never, never>;

/** The table a slot component gets: of any columns and features, with rows `TRow` and meta `TMeta`. */
type SlotTable<TRow, TMeta extends object> = Table<
  TRow,
  readonly [],
  TableDef<TRow, readonly AnyColumn<TRow>[], readonly AnyFeature[], TMeta>
>;

/**
 * What a cell component receives as `cell`. `TValue` is the column's value,
 * `TRow` the table's row type, and `TPartApi` what the column's `parts` add:
 * `SelectionCellApi` for `selectable()`, the only part that adds members.
 * `TMeta` is the type of the table's `meta`, as `defineTable` names it.
 */
export type CellApi<TValue, TRow = unknown, TPartApi = NoPartApi, TMeta extends object = TableMeta> = {
  readonly value: TValue;
  readonly row: Row<TRow>;
  readonly column: ColumnView<TRow>;
  readonly table: SlotTable<TRow, TMeta>;
  readonly meta: Readonly<TMeta>;
} & TPartApi;

/**
 * What a header component receives as `header`. `column` is undefined over a
 * group. `TPartApi` is what the column's `parts` add: `SelectionHeaderApi` for
 * `selectable()`.
 */
export type HeaderApi<TRow = unknown, TPartApi = NoPartApi, TMeta extends object = TableMeta> = {
  readonly header: HeaderCell<TRow>;
  readonly column: ColumnView<TRow> | undefined;
  readonly table: SlotTable<TRow, TMeta>;
  readonly meta: Readonly<TMeta>;
} & TPartApi;

/**
 * What a footer component receives as `footer`: the column, shown rows, and
 * their data values. Feature parts add nothing to a footer, so unlike
 * `CellApi` and `HeaderApi` it takes no part API.
 */
export type FooterApi<TValue, TRow = unknown, TMeta extends object = TableMeta> = {
  readonly column: ColumnView<TRow>;
  readonly rows: readonly Row<TRow>[];
  /** The column's value for each data row in `rows`. */
  readonly values: readonly TValue[];
  readonly table: SlotTable<TRow, TMeta>;
  readonly meta: Readonly<TMeta>;
};

/** Parts attached to slot components via the deprecated `defineCell`. Kept out-of-band so components and RSC client references are never mutated or probed. */
const componentParts = new WeakMap<object, readonly AnyFeaturePart[]>();
const noParts: readonly AnyFeaturePart[] = Object.freeze([]);

/**
 * Attaches feature parts to a slot component, for every column it renders in,
 * without reading or mutating any property on it. Returns the component
 * itself; a second call on the same component replaces its parts everywhere.
 * The parts belong to this exact component, so a wrapper such as the one
 * `withProps` returns doesn't have them.
 *
 * @deprecated Put `parts` on the column instead, as in
 * `col.custom("select", { parts: [selectable()], cell: SelectCell })`.
 */
export function attachParts<TComponent extends object>(component: TComponent, parts: readonly AnyFeaturePart[]): TComponent {
  componentParts.set(component, Object.freeze([...parts]));
  return component;
}

/** Returns the feature parts attached to `component`, or an empty list. */
export const partsOf = (component: unknown): readonly AnyFeaturePart[] =>
  (typeof component === "function" || (typeof component === "object" && component !== null) ? componentParts.get(component) : undefined) ??
  noParts;

/**
 * Finds the first feature part named `feature` across a column's `parts`
 * and the parts the deprecated `defineCell` put on its slot component (column
 * parts take precedence).
 */
export const findFeaturePart = (
  feature: string,
  columnParts: readonly AnyFeaturePart[] | undefined,
  component: unknown,
): AnyFeaturePart | undefined => {
  if (columnParts) {
    for (const part of columnParts) {
      if (part.feature === feature) return part;
    }
  }
  for (const part of partsOf(component)) {
    if (part.feature === feature) return part;
  }
  return undefined;
};

/** Reads the selection scope (`"page"` or `"matching"`) from a `selectable()` feature part. */
export const selectionScopeOf = (part: AnyFeaturePart | undefined): SelectionScope => {
  const config = part?.config;
  return typeof config === "object" && config !== null && "scope" in config && config.scope === "matching" ? "matching" : "page";
};

/** Extracts a column's values for every data row in `rows`, for `<Footer>` components. */
export const footerValues = <TRow>(column: ColumnView<TRow>, rows: readonly Row<TRow>[]): readonly unknown[] => {
  const getValue = column.column.getValue;
  const out: unknown[] = [];
  for (const row of rows) {
    if (row.kind === "data") out.push(getValue?.(row.original));
  }
  return out;
};

// Infer across the tuple so a row-agnostic defineColumn can use its siblings' row type.
type Rows<C extends AnyColumn> = [C] extends [Column<infer R>] ? R : never;

type SelectionPart<C extends AnyColumn, Api> =
  Extract<NonNullable<C["parts"]>[number], { readonly feature: "selection" }> extends never ? NoPartApi : Api;

type MetaMark<C> = C extends { readonly id: string } ? ("~tableMeta" extends keyof C ? NonNullable<C["~tableMeta"]> : never) : never;

/** The table meta the columns' components read, as `defineColumns` names it. */
type SlotMeta<C extends AnyColumn> = [MetaMark<C>] extends [never]
  ? TableMeta
  : [MetaMark<C>] extends [(meta: infer M extends object) => void]
    ? M
    : TableMeta;

/** Props the adapters supply to each slot, keyed by column id. */
export type ColumnSlotProps<C extends AnyColumn> = {
  readonly [K in C as K["id"]]: {
    readonly cell: { readonly cell: CellApi<Required<K>["~value"], Rows<C>, SelectionPart<K, SelectionCellApi>, SlotMeta<C>> };
    readonly header: { readonly header: HeaderApi<Rows<C>, SelectionPart<K, SelectionHeaderApi>, SlotMeta<C>> };
    readonly footer: { readonly footer: FooterApi<Required<K>["~value"], Rows<C>, SlotMeta<C>> };
  };
};

type SlotValues = Pick<AnyColumn, "cell" | "header" | "footer">;

/** Copies only slot overrides onto columns. Adapters check component types before calling this. */
export function withColumnSlots<const C extends readonly AnyColumn[]>(
  columns: C,
  byId: Readonly<Record<string, SlotValues | undefined>>,
): Readonly<C> {
  const result = columns.map((column) => {
    if (!Object.prototype.hasOwnProperty.call(byId, column.id)) return column;
    const slots = byId[column.id];
    if (!slots) return column;
    return Object.freeze({
      ...column,
      cell: slots.cell ?? column.cell,
      header: slots.header ?? column.header,
      footer: slots.footer ?? column.footer,
    });
  });
  // map preserves the tuple order and only replaces opaque component slots.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return Object.freeze(result) as unknown as Readonly<C>;
}
