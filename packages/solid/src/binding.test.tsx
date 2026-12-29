import { createRoot, createSignal, createStore, flush, runWithOwner } from "solid-js";
import { describe, expect, it } from "vitest";
import { createTableBinding } from "./binding.js";
import {
  columnLayout,
  createColumnState,
  createFeatureState,
  createFilterDraft,
  createTable,
  createTableRequest,
  createTableRows,
  defineStateAdapter,
  defineTable,
  filtering,
  pagination,
  remoteFiltering,
  remotePagination,
  remoteSorting,
  selection,
  sorting,
  visibility,
  type TableStore,
} from "./index.js";
import { get, mount, settle } from "./test/dom.js";

interface User {
  readonly id: string;
  readonly name: string;
}

const usersTable = defineTable<User>()({
  getRowId: (u) => u.id,
  columns: (col) => [col.key("name", { sortable: true })],
  features: [
    remoteSorting(),
    remoteFiltering({ initial: { q: "" } }),
    remotePagination({ sizes: [10, 25] }),
  ],
});

const selectableUsersTable = defineTable<User>()({
  getRowId: (u) => u.id,
  columns: (col) => [col.key("name", { sortable: true })],
  features: [remoteSorting(), remoteFiltering({ initial: { q: "" } }), remotePagination({ sizes: [10, 25] }), selection()],
});

const ordersTable = defineTable<{ readonly id: string; readonly total: number }>()({
  getRowId: (o) => o.id,
  columns: (col) => [col.key("total", { sortable: true })],
  features: [sorting(), pagination({ sizes: [5, 10] })],
});

const appUrl = defineStateAdapter({
  features: ["sorting", "pagination", "filtering"] as const,
  parse(raw: Readonly<Record<string, string | undefined>>) {
    const sort = raw.sort ?? "";
    const page = Number(raw.page ?? "1");
    return {
      sorting: sort
        .split(",")
        .filter(Boolean)
        .map((part) => {
          const [id, dir] = part.split(".");
          return { id: id ?? "", desc: dir === "desc" };
        }),
      pagination: { pageIndex: Number.isFinite(page) && page >= 1 ? Math.trunc(page) - 1 : 0 },
      filtering: { q: raw.q ?? "" },
    };
  },
  serialize(state) {
    const sp = new URLSearchParams();
    if (state.sorting?.length) sp.set("sort", state.sorting.map((s) => `${s.id}.${s.desc ? "desc" : "asc"}`).join(","));
    if (state.pagination && state.pagination.pageIndex > 0) sp.set("page", String(state.pagination.pageIndex + 1));
    const q = state.filtering?.q;
    if (typeof q === "string" && q) sp.set("q", q);
    return sp;
  },
});

type IsKnown = (id: string) => boolean;
const byName: IsKnown = (id) => id === "name";
const byNothing: IsKnown = (id) => id === "";

// A binding whose `input` follows `onWrite` only when `mirror` is set.
const setupRouterBinding = (mirror: boolean) =>
  createRoot((dispose) => {
    const writes: string[] = [];
    const [search, setSearch] = createSignal<Readonly<Record<string, string | undefined>>>({});
    const { bind } = createTableBinding(usersTable, appUrl, {
      input: search,
      onWrite(sp) {
        writes.push(sp.toString());
        if (mirror) setSearch(Object.fromEntries(sp));
      },
    });
    const table = createTable(usersTable, () => ({ bind: bind() }));
    flush();
    return { dispose, table, writes };
  });

const layoutTable = defineTable<{ readonly id: string; readonly name: string }>()({
  getRowId: (row) => row.id,
  columns: (col) => [col.key("id"), col.key("name", { sortable: true })],
  features: [sorting(), columnLayout(), visibility()],
});

const layoutAdapter = defineStateAdapter({
  features: ["sorting", "columnLayout", "visibility"] as const,
  parse: (_input: string) => ({}),
  serialize: (state) => state,
});

const invalidWrites: readonly (readonly [
  label: string,
  write: (table: TableStore<typeof layoutTable>) => void,
  feature: "sorting" | "columnLayout" | "visibility",
  expected: unknown,
])[] = [
  ["a duplicate sort", (table) => table.sorting.replace([{ id: "name", desc: false }, { id: "name", desc: true }]), "sorting", [{ id: "name", desc: false }]],
  ["an unsortable sort", (table) => table.sorting.replace([{ id: "id", desc: false }]), "sorting", []],
  ["an unknown sort", (table) => table.sorting.set("gone", "asc"), "sorting", []],
  ["a duplicate order", (table) => table.columnLayout.setOrder(["id", "name", "id"]), "columnLayout", { hidden: [], order: ["id", "name"], pinned: { start: [], end: [] }, sizes: {} }],
  ["a duplicate hidden column", (table) => table.visibility.setHidden(["name", "name"]), "visibility", { hidden: ["name"] }],
];

const datedTable = defineTable<User>()({
  getRowId: (u) => u.id,
  columns: (col) => [col.key("name", { label: "Name" })],
  features: [remoteFiltering<{ readonly from: Date }>({ initial: { from: new Date(0) } })],
});

const datedUrl = defineStateAdapter({
  features: ["filtering"] as const,
  parse: (from: string) => ({ filtering: { from: new Date(from) } }),
  serialize: (state) => (state.filtering?.from instanceof Date ? state.filtering.from.toISOString() : ""),
});

/** Types `text` at the caret as a browser does: the input changes first, then the event fires. */
const type = async (input: HTMLInputElement, text: string) => {
  input.setRangeText(text, input.selectionStart ?? 0, input.selectionEnd ?? 0, "end");
  input.dispatchEvent(new InputEvent("input", { bubbles: true }));
  await settle();
};

/** The input's text after each key, with `|` at the caret, starting from `a|c`. */
const typeXY = async (host: HTMLElement) => {
  const input = get(host, "input", HTMLInputElement);
  expect(input.value).toBe("ac");
  input.setSelectionRange(1, 1);
  const frames: string[] = [];
  for (const key of ["X", "Y"]) {
    await type(input, key);
    const caret = input.selectionStart ?? 0;
    frames.push(`${input.value.slice(0, caret)}|${input.value.slice(caret)}`);
  }
  return { input, frames };
};

describe("createTableBinding", () => {
  it.each(invalidWrites)("serializes normalized state after %s", (_label, write, feature, expected) => {
    createRoot((dispose) => {
      const written: unknown[] = [];
      const { bind } = createTableBinding(layoutTable, layoutAdapter, {
        input: "",
        onWrite: (state) => written.push(state[feature]),
      });
      write(createTable(layoutTable, () => ({ bind: bind() })));
      expect(written).toEqual([expected]);
      dispose();
    });
  });

  it("passes on a filter write or an input change that only moves a Date", () => {
    const { dispose, from, request, setFrom, table } = createRoot((disposeRoot) => {
      const [input, setInput] = createSignal("2026-01-01T00:00:00.000Z");
      const { bind } = createTableBinding(datedTable, datedUrl, {
        input,
        onWrite(next) {
          setInput(next);
        },
      });
      const dated = createTable(datedTable, () => ({ bind: bind() }));
      return { dispose: disposeRoot, from: input, request: createTableRequest(dated), setFrom: setInput, table: dated };
    });
    flush();
    expect(request().filtering.from).toEqual(new Date("2026-01-01T00:00:00.000Z"));

    setFrom("2026-02-01T00:00:00.000Z");
    flush();
    expect(request().filtering.from).toEqual(new Date("2026-02-01T00:00:00.000Z"));

    table.filtering.set("from", new Date("2026-03-01T00:00:00.000Z"));
    flush();
    expect(from()).toBe("2026-03-01T00:00:00.000Z");
    expect(request().filtering.from).toEqual(new Date("2026-03-01T00:00:00.000Z"));
    dispose();
  });

  it("syncs reactively with a signal source and emits atomic filter + page reset writes", () => {
    createRoot((dispose) => {
      const writes: string[] = [];
      const [search, setSearch] = createSignal<Readonly<Record<string, string | undefined>>>({
        page: "3",
        sort: "name.desc",
      });

      const { bind, state } = createTableBinding(usersTable, appUrl, {
        input: search,
        onWrite(sp) {
          writes.push(sp.toString());
          setSearch(Object.fromEntries(sp));
        },
      });

      const table = createTable(usersTable, () => ({ bind: bind() }));
      const request = createTableRequest(table);
      const filters = createFeatureState(table, "filtering");

      expect(state().pagination.pageIndex).toBe(2);
      expect(request().sorting).toEqual([{ id: "name", desc: true }]);

      table.filtering.set("q", "ada");
      flush();
      expect(writes).toEqual(["sort=name.desc&q=ada"]);
      expect(filters().q).toBe("ada");
      expect(state().pagination.pageIndex).toBe(0);

      // Composes multiple commands in one handler
      table.filtering.set("q", "grace");
      table.sorting.clear();
      flush();
      expect(writes[writes.length - 1]).toBe("q=grace");

      dispose();
    });
  });

  it("calls onWrite for a pagination reset only when the page changes", () => {
    const { dispose, table, writes } = setupRouterBinding(true);
    table.pagination.reset();
    expect(writes).toEqual([]);
    table.pagination.setPage(1);
    flush();
    table.pagination.reset();
    flush();
    expect(writes).toEqual(["page=2", ""]);
    table.pagination.reset();
    expect(writes).toEqual(["page=2", ""]);
    dispose();
  });

  it("works with a table that installs only a subset of the adapter's features", () => {
    createRoot((dispose) => {
      const [search, setSearch] = createSignal<Readonly<Record<string, string | undefined>>>({
        sort: "total.asc",
        page: "2",
      });
      const { bind } = createTableBinding(ordersTable, appUrl, {
        input: search,
        onWrite: (sp) => setSearch(Object.fromEntries(sp)),
      });
      const table = createTable(ordersTable, () => ({ bind: bind() }));
      const sort = createFeatureState(table, "sorting");
      const page = createFeatureState(table, "pagination");

      expect(sort()).toEqual([{ id: "total", desc: false }]);
      expect(page().pageIndex).toBe(1);

      table.pagination.setPage(0);
      flush();
      expect(search()).toEqual({ sort: "total.asc" });

      dispose();
    });
  });

  it("keeps a page and all-matching selection set after a filter write in the same handler", () => {
    createRoot((dispose) => {
      const filterUrl = defineStateAdapter({
        features: ["filtering"] as const,
        parse: (raw: { readonly q: string }) => ({ filtering: { q: raw.q } }),
        serialize: (state) => ({ q: typeof state.filtering?.q === "string" ? state.filtering.q : "" }),
      });
      const [search, setSearch] = createSignal({ q: "" });
      const { bind } = createTableBinding(selectableUsersTable, filterUrl, { input: search, onWrite: (next) => setSearch(next) });
      const table = createTable(selectableUsersTable, () => ({ bind: bind() }));
      const page = createFeatureState(table, "pagination");
      const selected = createFeatureState(table, "selection");
      flush();

      table.filtering.set("q", "ada");
      table.pagination.setPage(2);
      table.selection.selectAllMatching();
      flush();
      expect(search()).toEqual({ q: "ada" });
      expect(page().pageIndex).toBe(2);
      expect(selected().mode).toBe("all");

      runWithOwner(null, () => setSearch({ q: "grace" }));
      flush();
      expect(page().pageIndex).toBe(0);
      expect(selected().mode).toBe("ids");
      dispose();
    });
  });

  it("clears an all-matching selection when the source changes the filter, with no onWrite", () => {
    createRoot((dispose) => {
      const writes: string[] = [];
      const [search, setSearch] = createSignal<Readonly<Record<string, string | undefined>>>({ q: "ada" });
      const { bind } = createTableBinding(selectableUsersTable, appUrl, {
        input: search,
        onWrite(sp) {
          writes.push(sp.toString());
          setSearch(Object.fromEntries(sp));
        },
      });
      const table = createTable(selectableUsersTable, () => ({ bind: bind() }));
      const picked = createFeatureState(table, "selection");
      const page = createFeatureState(table, "pagination");
      flush();

      table.selection.selectAllMatching();
      flush();
      expect(picked().mode).toBe("all");

      // A link or the back button: the source changes without the table, from an event outside any owner.
      const navigate = (next: Readonly<Record<string, string | undefined>>) => runWithOwner(null, () => setSearch(next));
      navigate({ q: "grace", page: "2" });
      flush();
      expect(picked().mode).toBe("ids");
      expect(page().pageIndex).toBe(1);

      // A source that changes only the page keeps the selection.
      table.selection.selectAllMatching();
      flush();
      navigate({ q: "grace", page: "3" });
      flush();
      expect(picked().mode).toBe("all");
      expect(writes).toEqual([]);

      dispose();
    });
  });

  it("serializes with the current extra, from a plain value or an accessor", () => {
    // The URL holds a page number counted from `first`, and the table counts from 0.
    const pageUrl = defineStateAdapter({
      features: ["pagination"] as const,
      parse: (raw: number, first: number) => ({ pagination: { pageIndex: raw - first } }),
      serialize: (state, _defaults, first) => (state.pagination?.pageIndex ?? 0) + first,
    });
    const [first, setFirst] = createSignal(1);
    const writes: number[] = [];
    const onWrite = (output: number) => {
      writes.push(output);
    };
    const { dispose, fixed, live } = createRoot((disposeRoot) => {
      const fixedBinding = createTableBinding(ordersTable, pageUrl, { input: 1, extra: 1, onWrite });
      const liveBinding = createTableBinding(ordersTable, pageUrl, { input: first, extra: first, onWrite });
      return {
        dispose: disposeRoot,
        fixed: createTable(ordersTable, () => ({ bind: fixedBinding.bind() })),
        live: createTable(ordersTable, () => ({ bind: liveBinding.bind() })),
      };
    });
    flush();

    fixed.pagination.setPage(3);
    live.pagination.setPage(3);
    expect(writes).toEqual([4, 4]);

    setFirst(100);
    flush();
    live.pagination.setPage(3);
    expect(writes).toEqual([4, 4, 103]);
    dispose();
  });

  describe("with a function-typed extra", () => {
    const knownSort = defineStateAdapter({
      features: ["sorting"] as const,
      parse: (raw: string, isKnown: IsKnown) => ({ sorting: isKnown(raw) ? [{ id: raw, desc: false }] : [] }),
      serialize: (state) => state.sorting?.[0]?.id ?? "",
    });

    it("passes the function to parse instead of calling it", () => {
      createRoot((dispose) => {
        const { state } = createTableBinding(usersTable, knownSort, { input: "name", onWrite: () => {}, extra: byName });
        expect(state().sorting).toEqual([{ id: "name", desc: false }]);
        dispose();
      });
    });

    it("passes the function to serialize instead of calling it", () => {
      createRoot((dispose) => {
        const received: IsKnown[] = [];
        const recording = defineStateAdapter({
          features: ["sorting"] as const,
          parse: (_raw: string, _isKnown: IsKnown) => ({}),
          serialize(_state, _defaults, isKnown) {
            received.push(isKnown);
            return "";
          },
        });
        const { bind } = createTableBinding(usersTable, recording, { input: "", onWrite: () => {}, extra: byName });
        createTable(usersTable, () => ({ bind: bind() })).sorting.toggle("name");
        expect(received).toEqual([byName]);
        dispose();
      });
    });

    it("still reads the function through an accessor and follows its changes", () => {
      const [known, setKnown] = createSignal<{ readonly check: IsKnown }>({ check: byNothing });
      const { dispose, state } = createRoot((disposeRoot) => ({
        dispose: disposeRoot,
        ...createTableBinding(usersTable, knownSort, { input: "name", onWrite: () => {}, extra: () => known().check }),
      }));
      expect(state().sorting).toEqual([]);
      setKnown({ check: byName });
      flush();
      expect(state().sorting).toEqual([{ id: "name", desc: false }]);
      dispose();
    });
  });

  it.each([
    { name: "filtering", feature: filtering({ rows: () => true, initial: { q: "", status: "all" } }) },
    { name: "remoteFiltering", feature: remoteFiltering({ initial: { q: "", status: "all" } }) },
  ])("keeps earlier writes when a $name draft commits in the same handler", ({ feature }) => {
    createRoot((dispose) => {
      const start = { q: "", status: "all" };
      const both = { q: "ada", status: "open" };
      const def = defineTable<User>()({ getRowId: (u) => u.id, columns: (col) => [col.key("name")], features: [feature] });
      const adapter = defineStateAdapter({
        features: ["filtering"] as const,
        parse: (filters: typeof start) => ({ filtering: filters }),
        serialize: (state) => ({ ...start, ...state.filtering }),
      });
      const [filters, setFilters] = createSignal(start);
      const { bind } = createTableBinding(def, adapter, { input: filters, onWrite: (next) => setFilters(next) });
      const table = createTable(def, () => ({ bind: bind() }));
      const draft = createFilterDraft<typeof start>(table);
      flush();

      table.filtering.set("status", "open");
      draft.set("q", "ada");
      draft.commit();
      flush();
      expect(filters()).toEqual(both);
      expect(table.filtering.get()).toEqual(both);

      table.filtering.reset();
      flush();
      draft.set("status", "open");
      draft.commit();
      draft.set("q", "ada");
      draft.commit();
      flush();
      expect(filters()).toEqual(both);
      expect(table.filtering.get()).toEqual(both);
      dispose();
    });
  });

  describe("when extra comes from a Solid store", () => {
    interface Item {
      readonly id: string;
      readonly n: number;
    }
    interface Extra {
      defaultSort: { id: string; desc: boolean }[];
      filters: { range: { min: number } };
    }
    const items: readonly Item[] = [1, 2, 3].map((n) => ({ id: String(n), n }));
    const itemsTable = defineTable<Item>()({
      getRowId: (item) => item.id,
      columns: (col) => [col.key("n", { sortable: true })],
      features: [
        sorting(),
        filtering({
          initial: { range: { min: 0 } },
          rows: (row: Item, filters: Extra["filters"]) => row.n >= filters.range.min,
        }),
      ],
    });
    const fromExtra = defineStateAdapter({
      features: ["sorting", "filtering"] as const,
      parse: (_input: null, extra: Extra) => ({ sorting: extra.defaultSort, filtering: extra.filters }),
      serialize: (state) => JSON.stringify(state),
    });

    const forms: readonly (readonly [string, (extra: Extra) => Extra | (() => Extra)])[] = [
      ["an accessor", (extra) => () => extra],
      ["an accessor that spreads the store", (extra) => () => ({ ...extra })],
      ["the store itself", (extra) => extra],
    ];

    it.each(forms)("follows nested changes made in place through %s", (_name, toExtra) => {
      createRoot((dispose) => {
        const writes: string[] = [];
        const [store, setStore] = createStore<{ extra: Extra }>({
          extra: { defaultSort: [{ id: "n", desc: false }], filters: { range: { min: 0 } } },
        });
        const { bind, state } = createTableBinding(itemsTable, fromExtra, {
          input: null,
          extra: toExtra(store.extra),
          onWrite: (output) => writes.push(output),
        });
        const table = createTable(itemsTable, () => ({ bind: bind() }));
        const view = createTableRows(table, () => items);
        const shown = () => view().rows.map((row) => row.original.n);
        const direction = createColumnState(table, "n", sorting);
        const change = (edit: (extra: Extra) => void) => {
          runWithOwner(null, () => setStore((draft) => edit(draft.extra)));
          flush();
        };
        flush();
        expect(shown()).toEqual([1, 2, 3]);
        expect(direction()).toBe("asc");

        change((extra) => {
          for (const sort of extra.defaultSort) sort.desc = true;
        });
        expect(shown()).toEqual([3, 2, 1]);
        expect(direction()).toBe("desc");

        change((extra) => {
          extra.filters.range.min = 2;
        });
        expect(shown()).toEqual([3, 2]);

        // A second change to the same object starts from a snapshot, not the store's own value.
        change((extra) => {
          extra.filters.range.min = 3;
        });
        expect(shown()).toEqual([3]);
        expect(state().filtering).toEqual({ range: { min: 3 } });

        const before = bind();
        change((extra) => {
          extra.filters.range = { min: 3 };
        });
        expect(bind().filtering).toBe(before.filtering);

        table.sorting.clear();
        expect(writes).toEqual([JSON.stringify({ sorting: [], filtering: { range: { min: 3 } } })]);
        dispose();
      });
    });
  });

  describe("when the router commits after onWrite returns", () => {
    it("composes writes in one synchronous handler, even across a flush", () => {
      const { dispose, table, writes } = setupRouterBinding(false);
      table.filtering.set("q", "ada");
      flush();
      table.sorting.set("name", "asc");
      expect(writes).toEqual(["q=ada", "sort=name.asc&q=ada"]);
      dispose();
    });

    it("starts from the lagging input again after a microtask", async () => {
      const { dispose, table, writes } = setupRouterBinding(false);
      table.filtering.set("q", "ada");
      expect(table.filtering.get()).toEqual({ q: "" });
      await Promise.resolve();
      table.sorting.set("name", "asc");
      expect(writes).toEqual(["q=ada", "sort=name.asc"]);
      dispose();
    });

    it("keeps earlier writes when onWrite sets a local input signal", async () => {
      const { dispose, table, writes } = setupRouterBinding(true);
      table.filtering.set("q", "ada");
      await Promise.resolve();
      expect(table.filtering.get()).toEqual({ q: "ada" });
      table.sorting.set("name", "asc");
      expect(writes).toEqual(["q=ada", "sort=name.asc&q=ada"]);
      dispose();
    });
  });

  describe("typing in the middle of a filter input whose template has another changing attribute", () => {
    type Query = Readonly<Record<string, string | undefined>>;

    it("keeps the text and caret when the attribute reads the bound source", async () => {
      const { host } = mount(() => {
        const [search, setSearch] = createSignal<Query>({ q: "ac" });
        const { bind } = createTableBinding(usersTable, appUrl, { input: search, onWrite: (sp) => setSearch(Object.fromEntries(sp)) });
        const table = createTable(usersTable, () => ({ bind: bind() }));
        const filters = createFeatureState(table, "filtering");
        return <input data-other={search().q} value={filters().q} onInput={(event) => table.filtering.set("q", event.currentTarget.value)} />;
      });
      const { input, frames } = await typeXY(host);
      expect(frames).toEqual(["aX|c", "aXY|c"]);
      expect(input.dataset["other"]).toBe("aXYc");
    });

    it("keeps the text and caret when the attribute reads a local signal set in onInput", async () => {
      const { host } = mount(() => {
        const [search, setSearch] = createSignal<Query>({ q: "ac" });
        const [typed, setTyped] = createSignal("ac");
        const { bind } = createTableBinding(usersTable, appUrl, { input: search, onWrite: (sp) => setSearch(Object.fromEntries(sp)) });
        const table = createTable(usersTable, () => ({ bind: bind() }));
        const filters = createFeatureState(table, "filtering");
        return (
          <input
            data-other={typed()}
            value={filters().q}
            onInput={(event) => {
              setTyped(event.currentTarget.value);
              table.filtering.set("q", event.currentTarget.value);
            }}
          />
        );
      });
      const { input, frames } = await typeXY(host);
      expect(frames).toEqual(["aX|c", "aXY|c"]);
      expect(input.dataset["other"]).toBe("aXYc");
    });

    it("keeps the text and caret with a hand-written controlled binding", async () => {
      const { host } = mount(() => {
        const [filter, setFilter] = createSignal({ q: "ac" });
        const table = createTable(usersTable, () => ({
          bind: { filtering: { kind: "controlled", state: filter(), onStateChange: (update) => void setFilter(update) } },
        }));
        const filters = createFeatureState(table, "filtering");
        return <input data-other={filter().q} value={filters().q} onInput={(event) => table.filtering.set("q", event.currentTarget.value)} />;
      });
      const { input, frames } = await typeXY(host);
      expect(frames).toEqual(["aX|c", "aXY|c"]);
      expect(input.dataset["other"]).toBe("aXYc");
    });
  });
});
