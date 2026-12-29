import type { Accessor } from "solid-js";
import { expectTypeOf, it } from "vitest";
import { createColumnResize, type ColumnResize, type ColumnResizeOptions, type ResizeHandleProps } from "./a11y.js";
import { columnLayout, createTable, createVisibleColumns, defineTable, hasFeature, visibility, type AnyColumnView, type HeaderApi, type Table } from "./index.js";

interface User {
  readonly id: string;
  readonly name: string;
}

const table = createTable(
  defineTable<User>()({ getRowId: (user) => user.id, columns: (col) => [col.key("name")], features: [columnLayout()] }),
);

const generic = <TRow,>(any: Table<TRow>) => (hasFeature(any, columnLayout) ? createColumnResize(any) : undefined);
const slot = (header: HeaderApi<User>) => (hasFeature(header.table, columnLayout) ? createColumnResize(header.table) : undefined);

it("types the preview and the handle props", () => {
  const resize = createColumnResize(table, { min: 60, max: 400, step: 10 });
  expectTypeOf(resize).toEqualTypeOf<ColumnResize>();
  expectTypeOf(resize.previewVars).toEqualTypeOf<Accessor<Readonly<Record<string, string>>>>();
  expectTypeOf(resize.handleProps).returns.toEqualTypeOf<ResizeHandleProps>();
  expectTypeOf(createColumnResize).parameter(1).toEqualTypeOf<ColumnResizeOptions | undefined>();
});

it("spreads on an element, for a column of any rows", () => {
  const resize = createColumnResize(table);
  const Handle = (props: { readonly column: AnyColumnView }) => <span {...resize.handleProps(props.column)} class="resize" />;
  const Named = () => <div {...resize.handleProps(createVisibleColumns(table)()[0]!)} aria-label="Width" />;
  expectTypeOf(Handle).toBeFunction();
  expectTypeOf(Named).toBeFunction();
});

it("needs a table with columnLayout", () => {
  const hiding = createTable(
    defineTable<User>()({ getRowId: (user) => user.id, columns: (col) => [col.key("name")], features: [visibility()] }),
  );
  // @ts-expect-error -- visibility() has no widths.
  createColumnResize(hiding);
  // A generic component and a slot check for the feature first.
  expectTypeOf(generic).returns.toEqualTypeOf<ColumnResize | undefined>();
  expectTypeOf(slot).returns.toEqualTypeOf<ColumnResize | undefined>();
});
