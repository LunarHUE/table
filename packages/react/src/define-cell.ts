import { attachParts, type AnyFeaturePart, type CellApi, type FooterApi, type HeaderApi, type NoPartApi } from "@lunarhue/table-core";
import type { ReactNode } from "react";

// Slot API types are shared from `@lunarhue/table-core` so React and Solid
// stay identical. The deprecated `defineCell` wraps `attachParts` with React's component
// return constraint, with no hooks so the server entry exports it too.

export type { CellApi, FooterApi, HeaderApi, NoPartApi };

/**
 * Attaches feature parts to a cell or header component, for every column it
 * renders in, and returns the component itself. It never reads or changes the
 * component, and a second call replaces its parts everywhere.
 *
 * @deprecated Put `parts` on the column instead:
 * `col.custom("select", { parts: [selectable()], cell: SelectCell, header: SelectHeader })`.
 * One `selectable()` there covers the cell and the header, and it still applies
 * when `withProps` wraps a component. To share the column between tables, make
 * it with `defineColumn`.
 */
export function defineCell<TComponent extends (...args: never) => ReactNode>(
  component: TComponent,
  ...parts: readonly AnyFeaturePart[]
): TComponent {
  return attachParts(component, parts);
}
