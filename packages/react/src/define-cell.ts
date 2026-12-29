import { attachParts, type AnyFeaturePart, type CellApi, type FooterApi, type HeaderApi, type NoPartApi } from "@lunarhue/table-core";
import type { ReactNode } from "react";

// Slot API types are shared from `@lunarhue/table-core` so React and Solid
// stay identical. `defineCell` wraps `attachParts` with React's component
// return constraint, with no hooks so the server entry exports it too.

export type { CellApi, FooterApi, HeaderApi, NoPartApi };

/**
 * Attaches feature parts to a cell, header or footer component, for every
 * column it renders in. Only `selectable()` adds members:
 * `defineCell(SelectCell, selectable())` gives a cell `selected`, `canSelect`
 * and `toggleSelected`, and a header `checked`, `indeterminate` and `toggle`.
 * `<Footer>` reads no parts, and a custom feature's part adds nothing. Read a
 * custom feature's state with `useRowState` or `useCellState` instead.
 *
 * Returns the component itself, untouched; a second call replaces the parts.
 * It reads no property of the component, so a client reference from a server
 * component works.
 *
 * `withProps` returns a new component without the original's attached parts.
 * Call `defineCell` last, or put `parts` on the column.
 */
export function defineCell<TComponent extends (...args: never) => ReactNode>(
  component: TComponent,
  ...parts: readonly AnyFeaturePart[]
): TComponent {
  return attachParts(component, parts);
}
