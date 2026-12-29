import { expectTypeOf, it } from "vitest";
import type { PageCursors } from "./cursor-pagination.js";
import type { PagePosition, PaginationApi } from "./pagination.js";

it("takes the cursors an API may send", () => {
  expectTypeOf<{ readonly next: string | null }>().toExtend<PageCursors>();
  expectTypeOf<{ readonly prev: string | undefined; readonly next: string | null | undefined }>().toExtend<PageCursors>();
  expectTypeOf<{ readonly next: number }>().not.toExtend<PageCursors>();
});

it("sets a page together with its cursor", () => {
  expectTypeOf<PaginationApi["setPosition"]>().parameter(0).toEqualTypeOf<PagePosition | ((prev: PagePosition) => PagePosition)>();
  // @ts-expect-error A page needs its cursor, or null for the first page.
  expectTypeOf<PaginationApi["setPosition"]>().toBeCallableWith({ pageIndex: 1 });
});
