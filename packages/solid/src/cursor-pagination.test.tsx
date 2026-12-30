import { createRoot, createSignal, flush } from "solid-js";
import { describe, expect, it } from "vitest";
import {
  createCursorPagination,
  createTable,
  createTableBinding,
  defineStateAdapter,
  defineTable,
  remoteFiltering,
  remotePagination,
  remoteSorting,
  type PageCursors,
  type TransactionOptions,
} from "./index.js";
import { get, mount } from "./test/dom.js";

interface User {
  readonly id: string;
  readonly name: string;
}

const usersTable = defineTable<User>()({
  getRowId: (user) => user.id,
  columns: (col) => [col.key("name", { sortable: true })],
  features: [remoteSorting(), remoteFiltering({ initial: { q: "" } }), remotePagination({ mode: "cursor", sizes: [10, 25] })],
});

/** A pager in a component's owner, and the cursors its page loaded with. */
const setup = (initial?: PageCursors) => {
  const table = createRoot(() => createTable(usersTable));
  const [cursors, setCursors] = createSignal<PageCursors | undefined>(initial);
  const pager = createRoot(() => createCursorPagination(table, cursors));
  const load = (next: PageCursors | undefined) => {
    setCursors(next);
    flush();
  };
  return { table, pager, load };
};

describe("createCursorPagination", () => {
  it("steps through a next-only API and back", () => {
    const { table, pager, load } = setup();
    expect(pager).toMatchObject({ pageIndex: 0, pageSize: 10, cursor: null, canPrev: false, canNext: false, sizes: [10, 25] });
    load({ next: "c1" });
    expect(pager.canNext).toBe(true);
    pager.next();
    flush();
    expect(pager).toMatchObject({ pageIndex: 1, cursor: "c1", canPrev: true, canNext: false });
    load({ next: "c2" });
    pager.next();
    load({ next: null });
    expect(pager).toMatchObject({ pageIndex: 2, cursor: "c2", canPrev: true, canNext: false });
    pager.prev();
    flush();
    expect(pager).toMatchObject({ pageIndex: 1, cursor: "c1", canPrev: true });
    pager.prev();
    flush();
    expect(pager).toMatchObject({ pageIndex: 0, cursor: null, canPrev: false });
    expect(table.getRequest().pagination).toEqual({ pageIndex: 0, pageSize: 10 });
  });

  it("uses the server's prev cursor", () => {
    const { table, pager, load } = setup();
    table.pagination.setPosition({ pageIndex: 3, cursor: "c3" });
    flush();
    expect(pager.canPrev).toBe(false);
    load({ prev: "c2", next: "c4" });
    expect(pager.canPrev).toBe(true);
    pager.prev();
    flush();
    expect(pager).toMatchObject({ pageIndex: 2, cursor: "c2" });
  });

  it.each([
    ["filter", (table: ReturnType<typeof setup>["table"]) => table.filtering.set("q", "a")],
    ["sort", (table: ReturnType<typeof setup>["table"]) => table.sorting.toggle("name")],
    ["page size", (table: ReturnType<typeof setup>["table"]) => table.pagination.setPageSize(25)],
  ] as const)("goes back to the first page and forgets the others on a %s change", (_name, change) => {
    const { table, pager, load } = setup({ next: "c1" });
    pager.next();
    load({ next: "c2" });
    pager.next();
    flush();
    expect(pager.canPrev).toBe(true);
    change(table);
    flush();
    expect(pager).toMatchObject({ pageIndex: 0, cursor: null, canPrev: false });
    table.pagination.setPosition({ pageIndex: 2, cursor: "c2" });
    flush();
    expect(pager.canPrev).toBe(false);
  });

  it("follows requestKey, and turns next back on when the new page arrives", () => {
    const { table, pager, load } = setup();
    load({ next: "c1", requestKey: table.getRequestKey() });
    expect(pager.canNext).toBe(true);
    table.filtering.set("q", "a");
    flush();
    expect(pager.canNext).toBe(false);
    load({ next: "c1", requestKey: table.getRequestKey() });
    expect(pager.canNext).toBe(true);
  });

  it("goes to the first page from anywhere", () => {
    const { table, pager } = setup();
    table.pagination.setPosition({ pageIndex: 7, cursor: "c7" });
    pager.first();
    flush();
    expect(pager).toMatchObject({ pageIndex: 0, cursor: null });
  });

  it("shares the visited pages between two pagers and with a later one", () => {
    const { table, pager, load } = setup({ next: "c1" });
    pager.next();
    load({ next: "c2" });
    pager.next();
    flush();
    const other = createRoot(() => createCursorPagination(table, () => undefined));
    expect(other.canPrev).toBe(true);
    other.prev();
    flush();
    expect(pager).toMatchObject({ pageIndex: 1, cursor: "c1" });
  });

  it("drives buttons with its commands as handlers", () => {
    const { pager, load } = setup({ next: "c1" });
    const { host } = mount(() => (
      <nav>
        <button class="prev" disabled={!pager.canPrev} onClick={pager.prev} />
        <output>{pager.pageIndex + 1}</output>
        <button class="next" disabled={!pager.canNext} onClick={pager.next} />
      </nav>
    ));
    const button = (name: string) => get(host, `.${name}`, HTMLButtonElement);
    expect(button("prev").disabled).toBe(true);
    button("next").click();
    load({ next: null });
    expect(host.textContent).toBe("2");
    expect(button("next").disabled).toBe(true);
    button("prev").click();
    flush();
    expect(host.textContent).toBe("1");
  });
});

type Search = Readonly<Record<string, string | undefined>>;

const url = defineStateAdapter({
  features: ["filtering", "pagination"] as const,
  parse: (raw: Search) => ({
    filtering: { q: raw.q ?? "" },
    pagination: { pageIndex: Number(raw.page ?? "1") - 1, cursor: raw.cursor ?? null },
  }),
  serialize(state) {
    const out: Record<string, string> = {};
    const q = state.filtering?.q;
    if (typeof q === "string" && q) out.q = q;
    if (state.pagination && state.pagination.pageIndex > 0) out.page = String(state.pagination.pageIndex + 1);
    if (state.pagination?.cursor) out.cursor = state.pagination.cursor;
    return out;
  },
});

const setupUrl = (start: Search) => {
  const writes: Search[] = [];
  const [search, setSearch] = createSignal<Search>(start);
  const [cursors, setCursors] = createSignal<PageCursors | undefined>(undefined);
  const { table, pager } = createRoot(() => {
    const { bind } = createTableBinding(usersTable, url, {
      input: search,
      onWrite(out) {
        writes.push(out);
        setSearch(out);
      },
    });
    const bound = createTable(usersTable, () => ({ bind: bind() }));
    return { table: bound, pager: createCursorPagination(bound, cursors) };
  });
  const load = (next: PageCursors) => {
    setCursors(next);
    flush();
  };
  const visit = (to: Search) => {
    setSearch(to);
    flush();
  };
  flush();
  return { table, pager, load, visit, writes };
};

describe("createCursorPagination bound to the URL", () => {
  it("navigates once per step, with the page and its cursor", () => {
    const { pager, load, writes } = setupUrl({});
    load({ next: "c1" });
    pager.next();
    flush();
    expect(writes).toEqual([{ page: "2", cursor: "c1" }]);
    expect(pager).toMatchObject({ pageIndex: 1, cursor: "c1" });
    pager.prev();
    flush();
    expect(writes).toEqual([{ page: "2", cursor: "c1" }, {}]);
  });

  it("moves one page when next is pressed twice before the URL changes", () => {
    const { pager, load, writes } = setupUrl({});
    load({ next: "c1" });
    pager.next();
    pager.next();
    flush();
    expect(writes).toEqual([{ page: "2", cursor: "c1" }]);
  });

  it("keeps the visited pages across the back button", () => {
    const { pager, load, visit } = setupUrl({});
    load({ next: "c1" });
    pager.next();
    load({ next: "c2" });
    pager.next();
    flush();
    visit({ page: "2", cursor: "c1" });
    expect(pager).toMatchObject({ pageIndex: 1, canPrev: true });
    visit({ page: "3", cursor: "c2" });
    pager.prev();
    flush();
    expect(pager).toMatchObject({ pageIndex: 1, cursor: "c1" });
  });

  it("drops the visited pages when a link changes the filter and keeps the page", () => {
    const { pager, load, visit } = setupUrl({});
    load({ next: "c1" });
    pager.next();
    load({ next: "c2" });
    pager.next();
    flush();
    visit({ q: "a", page: "3", cursor: "c2" });
    expect(pager).toMatchObject({ pageIndex: 2, canPrev: false });
  });

  it("opens a deep link with the way back the API gives", () => {
    const { pager, load, writes } = setupUrl({ page: "4", cursor: "c3" });
    expect(pager).toMatchObject({ pageIndex: 3, cursor: "c3", canPrev: false, canNext: false });
    load({ prev: "c2" });
    expect(pager.canPrev).toBe(true);
    pager.prev();
    flush();
    expect(writes).toEqual([{ page: "3", cursor: "c2" }]);
  });
});

const setupTable = () => {
  const calls: (readonly [Search, (TransactionOptions | undefined)?])[] = [];
  const [search, setSearch] = createSignal<Search>({});
  const table = createRoot(() => {
    const { bind } = createTableBinding(usersTable, url, {
      input: search,
      onWrite(...args) {
        calls.push(args);
        setSearch(args[0]);
      },
    });
    return createTable(usersTable, () => ({ bind: bind() }));
  });
  flush();
  return { table, calls };
};

describe("transaction bound to the URL", () => {
  it("sets a cursor and a page in one onWrite, where batch takes two", () => {
    const { table, calls } = setupTable();
    const move = () => {
      table.pagination.setCursor("c1");
      table.pagination.setPage(1);
    };
    table.batch(move);
    expect(calls).toEqual([[{ cursor: "c1" }], [{ page: "2", cursor: "c1" }]]);
    table.pagination.reset();
    flush();
    calls.length = 0;

    table.transaction(move);
    flush();
    expect(calls).toEqual([[{ page: "2", cursor: "c1" }]]);
    expect(table.getState().pagination).toMatchObject({ pageIndex: 1, cursor: "c1" });
  });

  it("sends several features and the options in one onWrite", () => {
    const { table, calls } = setupTable();
    table.transaction(
      () => {
        table.filtering.set("q", "ada");
        table.pagination.setCursor("c2");
        table.pagination.setPage(2);
      },
      { replace: true },
    );
    flush();
    expect(calls).toEqual([[{ q: "ada", page: "3", cursor: "c2" }, { replace: true }]]);
    expect(table.getState().filtering).toEqual({ q: "ada" });
  });
});
