import { act, render, renderHook, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  bindGroup,
  createTableStore,
  defineTable,
  remoteFiltering,
  remotePagination,
  remoteSorting,
  useCursorPagination,
  useTable,
  type PageCursors,
  type PaginationState,
} from "./index.js";

interface User {
  readonly id: string;
  readonly name: string;
}

const usersTable = defineTable<User>()({
  getRowId: (user) => user.id,
  columns: (col) => [col.key("name", { sortable: true })],
  features: [remoteSorting(), remoteFiltering({ initial: { q: "" } }), remotePagination({ mode: "cursor", sizes: [10, 25] })],
});

const setup = (initial?: PageCursors) => {
  const table = createTableStore(usersTable);
  const hook = renderHook(({ cursors }: { readonly cursors: PageCursors | undefined }) => useCursorPagination(table, cursors), {
    initialProps: { cursors: initial },
  });
  const load = (cursors: PageCursors | undefined) => hook.rerender({ cursors });
  const pager = () => hook.result.current;
  return { table, pager, load };
};

/** Goes to page 2 of a next-only API. */
const visitTwo = () => {
  const made = setup({ next: "c1" });
  act(() => made.pager().next());
  made.load({ next: "c2" });
  act(() => made.pager().next());
  made.load({ next: "c3" });
  expect(made.pager()).toMatchObject({ pageIndex: 2, cursor: "c2", canPrev: true, canNext: true });
  return made;
};

describe("useCursorPagination", () => {
  it("steps through a next-only API and back", () => {
    const { table, pager, load } = visitTwo();
    act(() => pager().prev());
    load({ next: "c2" });
    expect(pager()).toMatchObject({ pageIndex: 1, cursor: "c1", canPrev: true, canNext: true });
    act(() => pager().prev());
    load({ next: "c1" });
    expect(pager()).toMatchObject({ pageIndex: 0, cursor: null, canPrev: false, canNext: true });
    expect(table.getRequest().pagination).toEqual({ pageIndex: 0, pageSize: 10 });
  });

  it("uses the server's prev cursor", () => {
    const { table, pager, load } = setup();
    act(() => table.pagination.setPosition({ pageIndex: 3, cursor: "c3" }));
    expect(pager().canPrev).toBe(false);
    load({ prev: "c2", next: null });
    expect(pager()).toMatchObject({ canPrev: true, canNext: false });
    act(() => pager().prev());
    expect(pager()).toMatchObject({ pageIndex: 2, cursor: "c2" });
  });

  it.each([
    ["filter", (table: ReturnType<typeof setup>["table"]) => table.filtering.set("q", "a")],
    ["sort", (table: ReturnType<typeof setup>["table"]) => table.sorting.toggle("name")],
    ["page size", (table: ReturnType<typeof setup>["table"]) => table.pagination.setPageSize(25)],
  ] as const)("goes back to the first page and forgets the others on a %s change", (_name, change) => {
    const { table, pager } = visitTwo();
    act(() => change(table));
    expect(pager()).toMatchObject({ pageIndex: 0, cursor: null, canPrev: false });
    act(() => table.pagination.setPosition({ pageIndex: 2, cursor: "c2" }));
    expect(pager().canPrev).toBe(false);
  });

  it("turns next off until cursors for the current request arrive", () => {
    const { table, pager, load } = setup();
    load({ next: "c1", requestKey: table.getRequestKey() });
    expect(pager().canNext).toBe(true);
    act(() => table.filtering.set("q", "a"));
    expect(pager().canNext).toBe(false);
    load({ next: "c1", requestKey: table.getRequestKey() });
    expect(pager().canNext).toBe(true);
  });

  it("goes to the first page from anywhere", () => {
    const { pager } = visitTwo();
    act(() => pager().first());
    expect(pager()).toMatchObject({ pageIndex: 0, cursor: null });
  });

  it("keeps its commands while the cursors are equal", () => {
    const { pager, load } = setup({ next: "c1" });
    const before = pager();
    load({ next: "c1" });
    expect(pager()).toBe(before);
  });
});

interface BoundPagerProps {
  readonly cursors: PageCursors;
}

function BoundPager({ cursors }: BoundPagerProps) {
  const [state, setState] = useState<{ readonly pagination: PaginationState }>({ pagination: { pageIndex: 0, pageSize: 10 } });
  const table = useTable(usersTable, { bind: bindGroup(["pagination"], { state, onStateChange: setState }) });
  const pager = useCursorPagination(table, cursors);
  return (
    <nav>
      <button type="button" onClick={pager.prev} disabled={!pager.canPrev}>
        prev
      </button>
      <output>{`${state.pagination.pageIndex}:${String(state.pagination.cursor)}`}</output>
      <button
        type="button"
        onClick={() => {
          pager.next();
          pager.next();
        }}
        disabled={!pager.canNext}
      >
        next
      </button>
    </nav>
  );
}

const status = () => screen.getByRole("status").textContent;
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

describe("useCursorPagination with state a component owns", () => {
  it("moves one page per loaded cursor and back", async () => {
    const user = userEvent.setup();
    const view = render(<BoundPager cursors={{ next: "c1" }} />);
    await user.click(button("next"));
    expect(status()).toBe("1:c1");
    expect(button("next").disabled).toBe(true);
    view.rerender(<BoundPager cursors={{ next: "c2" }} />);
    await user.click(button("next"));
    expect(status()).toBe("2:c2");
    await user.click(button("prev"));
    expect(status()).toBe("1:c1");
    await user.click(button("prev"));
    expect(status()).toBe("0:null");
    expect(button("prev").disabled).toBe(true);
  });

  it("renders on the server", () => {
    const html = renderToString(<BoundPager cursors={{ next: "c1" }} />);
    expect(html).toContain("0:undefined");
    expect(html).toMatch(/disabled=""[^>]*>prev/);
    expect(html).not.toMatch(/disabled=""[^>]*>next/);
  });
});
