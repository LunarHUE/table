import { withColumnSlots, type AnyColumn, type ColumnSlotProps } from "@lunarhue/table-core";
import type { Component } from "solid-js";

type Renderers<Props extends Record<string, Record<string, object>>> = {
  readonly [Id in keyof Props]?: {
    readonly [Slot in keyof Props[Id]]?: Component<Props[Id][Slot]>;
  };
};

/**
 * Checks components against each column's value, row and selection parts.
 * Returns frozen columns for defineTable. Omitted slots keep their defaults.
 * Columns from `defineColumns<Row, Meta>()` give the components a typed `meta`.
 */
export function defineRenderers<const C extends readonly AnyColumn[]>(columns: C) {
  return (renderers: Renderers<ColumnSlotProps<C[number]>>): Readonly<C> => withColumnSlots(columns, renderers);
}
