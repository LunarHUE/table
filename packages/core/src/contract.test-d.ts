import { expectTypeOf, it } from "vitest";
import { createRow, defineFeature, type DataRow, type DetailRow, type RowLike, type RowsEffect } from "./index.js";

it("lists every rows effect", () => {
  expectTypeOf<RowsEffect>().toEqualTypeOf<"matching" | "order" | "view" | "none">();
});

it("takes the order effect in a feature's state, its writes and its answer", () => {
  defineFeature({
    name: "ranking",
    state: {
      initial: 0,
      rowsEffect: "order",
      onRowsEffect: (effect, state) => {
        expectTypeOf(effect).toEqualTypeOf<RowsEffect>();
        return effect === "order" ? 0 : state;
      },
    },
    api: (ctx) => ({ rank: (by: number) => ctx.setState(by, { rowsEffect: "order" }) }),
  });
  // @ts-expect-error: no such effect
  defineFeature({ name: "ranking", state: { initial: 0, rowsEffect: "sort" } });
});

const expand = (row: RowLike): RowLike => ({ ...row, canExpand: true, isExpanded: true });

it("lets row stage helpers read and set the expansion flags", () => {
  expectTypeOf<RowLike["canExpand"]>().toEqualTypeOf<boolean | undefined>();
  expectTypeOf<RowLike["isExpanded"]>().toEqualTypeOf<boolean | undefined>();

  defineFeature({
    name: "expand",
    state: { initial: null },
    rowStage: { phase: "flatten", run: (rows) => rows.map(expand) },
  });
});

it("rejects expansion flags that aren't booleans", () => {
  const row: RowLike = { kind: "data", id: "a", index: 0, depth: 0, parentId: null, original: null };
  // @ts-expect-error: canExpand is a boolean
  expectTypeOf<RowLike>({ ...row, canExpand: "yes" });
  // @ts-expect-error: isExpanded is a boolean
  expectTypeOf<RowLike>({ ...row, isExpanded: "yes" });
});

it("keeps the flags optional on stage rows and required on finished rows", () => {
  expectTypeOf<Omit<RowLike, "canExpand" | "isExpanded">>().toExtend<RowLike>();
  expectTypeOf<DataRow<string>["canExpand"]>().toEqualTypeOf<boolean>();
  expectTypeOf<DetailRow<string>["isExpanded"]>().toEqualTypeOf<false>();
});

it("makes data rows of the original's type", () => {
  expectTypeOf(createRow({ id: "total", original: "sum" })).toEqualTypeOf<DataRow<string>>();
  // @ts-expect-error: a row needs an id
  createRow({ original: "sum" });
});
