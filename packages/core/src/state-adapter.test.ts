import { describe, expect, it, vi } from "vitest";
import { bindGroup, type ControlledGroupBinding, type ExternalGroupBinding } from "./bindings.js";
import { defineTable } from "./define-table.js";
import { filtering, remoteFiltering } from "./features/filtering.js";
import { pagination, remotePagination } from "./features/pagination.js";
import { selection } from "./features/selection.js";
import { remoteSorting, sorting } from "./features/sorting.js";
import { columnLayout, visibility } from "./features/visibility.js";
import { defineStateAdapter, resolveTableState } from "./state-adapter.js";
import { createTableStore } from "./store.js";

interface User {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly role: "admin" | "member";
}

interface UsersFilters {
  readonly q: string;
  readonly role: "all" | "admin" | "member";
}

const usersTable = defineTable<User>()({
  getRowId: (u) => u.id,
  columns: (col) => [
    col.key("name", { label: "Name", sortable: true }),
    col.key("email", { label: "Email", sortable: true }),
    col.key("role", { label: "Role", sortable: true }),
    col.key("id", { label: "ID" }),
  ],
  features: [
    remoteSorting(),
    remoteFiltering<UsersFilters>({ initial: { q: "", role: "all" } }),
    remotePagination({ sizes: [20, 50, 100] }),
    selection(),
    visibility(),
  ],
});

const ordersTable = defineTable<{ readonly id: string; readonly total: number }>()({
  getRowId: (o) => o.id,
  columns: (col) => [col.key("total", { label: "Total", sortable: true })],
  features: [sorting(), pagination({ sizes: [10, 25] })],
});

type RawSearch = Readonly<Record<string, string | readonly string[] | undefined>>;
interface FilterParser {
  parse(input: RawSearch): Readonly<Record<string, unknown>>;
}

const first = (v: string | readonly string[] | undefined): string => (typeof v === "string" ? v : (v?.[0] ?? ""));

const appTableUrl = defineStateAdapter({
  features: ["sorting", "pagination", "filtering"] as const,
  parse(raw: RawSearch, filterSchema?: FilterParser) {
    const sortStr = first(raw.sort);
    const pageNum = Number(first(raw.page));
    const sizeNum = Number(first(raw.size));
    return {
      sorting: sortStr
        .split(",")
        .filter(Boolean)
        .map((part) => {
          const [id, dir] = part.split(".");
          return { id: id ?? "", desc: dir === "desc" };
        }),
      pagination: {
        pageIndex: Number.isFinite(pageNum) && pageNum >= 1 ? Math.trunc(pageNum) - 1 : 0,
        ...(Number.isFinite(sizeNum) && sizeNum >= 1 ? { pageSize: Math.trunc(sizeNum) } : {}),
      },
      ...(filterSchema ? { filtering: filterSchema.parse(raw) } : {}),
    };
  },
  serialize(state, defaults) {
    const out: Record<string, string> = {};
    if (state.sorting?.length) {
      out.sort = state.sorting.map((s) => `${s.id}.${s.desc ? "desc" : "asc"}`).join(",");
    }
    if (state.pagination && state.pagination.pageIndex > 0) {
      out.page = String(state.pagination.pageIndex + 1);
    }
    if (state.pagination && state.pagination.pageSize !== defaults.pagination?.pageSize) {
      out.size = String(state.pagination.pageSize);
    }
    if (state.filtering) {
      for (const [k, v] of Object.entries(state.filtering)) {
        if (typeof v === "string" && v !== "" && v !== defaults.filtering?.[k]) {
          out[k] = v;
        }
      }
    }
    return out;
  },
});

const usersFilterParser: FilterParser = {
  parse(raw) {
    const role = first(raw.role);
    return {
      q: first(raw.q),
      role: role === "admin" || role === "member" ? role : "all",
    };
  },
};

describe("bindGroup", () => {
  it("shares one ControlledGroupBinding instance across every listed feature", () => {
    const onStateChange = vi.fn<(updater: (prev: { sorting: readonly []; pagination: { pageIndex: number; pageSize: number } }) => { sorting: readonly []; pagination: { pageIndex: number; pageSize: number } }) => void>();
    const state = { sorting: [] as const, pagination: { pageIndex: 0, pageSize: 20 } };
    const bound = bindGroup(["sorting", "pagination"] as const, { state, onStateChange });

    expect(bound.sorting).toBe(bound.pagination);
    expect(bound.sorting.kind).toBe("controlled-group");
    const group: ControlledGroupBinding<typeof state> = bound.sorting;
    expect(group.state).toBe(state);
  });

  it("shares one ExternalGroupBinding instance and dispatches atomic multi-feature patches once", () => {
    let current = {
      filtering: { q: "", role: "all" as const },
      pagination: { pageIndex: 3, pageSize: 20 },
    };
    const set = vi.fn<(next: typeof current) => void>((next) => {
      current = next;
    });
    const listeners = new Set<() => void>();
    const bound = bindGroup(["filtering", "pagination"] as const, {
      get: () => current,
      set,
      subscribe: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    });

    expect(bound.filtering).toBe(bound.pagination);
    const group: ExternalGroupBinding<typeof current> = bound.filtering;
    expect(group.kind).toBe("group");

    const store = createTableStore(usersTable, { bind: bound });
    store.filtering.set("q", "ada");

    expect(set).toHaveBeenCalledTimes(1);
    expect(current).toEqual({
      filtering: { q: "ada", role: "all" },
      pagination: { pageIndex: 0, pageSize: 20 },
    });
  });
});

const nullProto = <T extends object>(value: T): T => Object.assign(Object.create(null), value);

describe("resolveTableState", () => {
  it("matches a fresh store's defaults, request and requestKey when called with no overrides", () => {
    const resolved = resolveTableState(usersTable);
    const store = createTableStore(usersTable);

    expect(resolved.state).toEqual(store.getState());
    expect(resolved.request).toEqual(store.getRequest());
    expect(resolved.requestKey).toBe(store.getRequestKey());
  });

  it("normalizes unknown or unsortable column ids, merges partial pagination/filtering, and switches selection mode cleanly", () => {
    const resolved = resolveTableState(usersTable, {
      sorting: [
        { id: "name", desc: true },
        { id: "id", desc: false }, // unsortable
        { id: "deleted_col", desc: false }, // unknown
      ],
      pagination: { pageIndex: 2 }, // pageSize omitted -> inherits 20 from tableDef
      filtering: { q: "ada" }, // role omitted -> inherits "all"
      selection: { mode: "all", except: ["u1"] },
      visibility: { hidden: ["email", "ghost_col"] },
    });

    expect(resolved.state.sorting).toEqual([{ id: "name", desc: true }]);
    expect(resolved.state.pagination).toEqual({ pageIndex: 2, pageSize: 20 });
    expect(resolved.state.filtering).toEqual({ q: "ada", role: "all" });
    expect(resolved.state.selection).toEqual({ mode: "all", except: ["u1"] });
    expect(resolved.state.visibility).toEqual({ hidden: ["email"] });
    expect(resolved.request).toEqual({
      sorting: [{ id: "name", desc: true }],
      filtering: { q: "ada", role: "all" },
      pagination: { pageIndex: 2, pageSize: 20 },
    });
  });

  it("produces the exact same requestKey as a store initialized with matching bound state", () => {
    const resolved = resolveTableState(usersTable, {
      sorting: [{ id: "email", desc: false }],
      filtering: { q: "grace", role: "admin" },
      pagination: { pageIndex: 1, pageSize: 50 },
    });
    const store = createTableStore(usersTable, {
      bind: bindGroup(["sorting", "filtering", "pagination"] as const, {
        state: {
          sorting: resolved.state.sorting,
          filtering: resolved.state.filtering,
          pagination: resolved.state.pagination,
        },
        onStateChange: () => {},
      }),
    });

    expect(resolved.request).toEqual(store.getRequest());
    expect(resolved.requestKey).toBe(store.getRequestKey());
  });

  describe("with null-prototype feature values", () => {
    const table = defineTable<User>()({
      getRowId: (u) => u.id,
      columns: (col) => [col.key("name"), col.key("email")],
      features: [
        remoteFiltering<UsersFilters>({ initial: { q: "init", role: "member" } }),
        remotePagination({ sizes: [5, 10] }),
        columnLayout(),
      ],
    });

    it("keeps the default for every key the partial leaves out", () => {
      const { state } = resolveTableState(table, {
        filtering: nullProto({ q: "ada" }),
        pagination: nullProto({ pageIndex: 2 }),
      });
      expect(state.filtering).toEqual({ q: "ada", role: "member" });
      expect(state.pagination).toEqual({ pageIndex: 2, pageSize: 5 });
    });

    it("keeps the defaults when the partial is empty", () => {
      const { state } = resolveTableState(table, { filtering: nullProto({}) });
      expect(state.filtering).toEqual({ q: "init", role: "member" });
    });

    it("merges a partial column layout", () => {
      const { state } = resolveTableState(table, { columnLayout: nullProto({ sizes: { name: 100 } }) });
      expect(state.columnLayout).toEqual(resolveTableState(table, { columnLayout: { sizes: { name: 100 } } }).state.columnLayout);
      expect(state.columnLayout.sizes).toEqual({ name: 100 });
    });

    it("merges what an adapter's parse returns", () => {
      const adapter = defineStateAdapter({
        features: ["filtering"] as const,
        parse: (q: string) => ({ filtering: nullProto({ q }) }),
        serialize: (state) => JSON.stringify(state),
      });
      expect(adapter.resolve(table, "ada").state.filtering).toEqual({ q: "ada", role: "member" });
    });
  });
});

describe("defineStateAdapter", () => {
  it("reuses one shared adapter across tables with different feature subsets", () => {
    const users = appTableUrl.resolve(
      usersTable,
      { sort: "name.desc,bogus.asc", page: "2", size: "50", q: "ada", role: "admin" },
      usersFilterParser,
    );
    expect(users.state.sorting).toEqual([{ id: "name", desc: true }]);
    expect(users.state.pagination).toEqual({ pageIndex: 1, pageSize: 50 });
    expect(users.state.filtering).toEqual({ q: "ada", role: "admin" });
    expect(users.state.selection).toEqual({ mode: "ids", ids: [] });

    // Orders table has no `filtering` feature — same shared adapter works cleanly
    const orders = appTableUrl.resolve(ordersTable, { sort: "total.asc", page: "3" });
    expect(orders.state.sorting).toEqual([{ id: "total", desc: false }]);
    expect(orders.state.pagination).toEqual({ pageIndex: 2, pageSize: 10 });
    expect(orders.request).toEqual({});
  });

  it("serializes state cleanly while omitting defaults", () => {
    const defaults = resolveTableState(usersTable).state;
    expect(appTableUrl.serialize(defaults, defaults)).toEqual({});

    const out = appTableUrl.serialize(
      {
        sorting: [{ id: "name", desc: true }],
        pagination: { pageIndex: 1, pageSize: 50 },
        filtering: { q: "ada", role: "all" },
      },
      defaults,
    );
    expect(out).toEqual({ sort: "name.desc", page: "2", size: "50", q: "ada" });
  });

  it("passes extra to serialize so a conversion made in parse can be undone", () => {
    const priceUrl = defineStateAdapter({
      features: ["filtering"] as const,
      parse: (raw: string, rate: number) => ({ filtering: { min: Number(raw) * rate } }),
      serialize: (state, _defaults, rate) => String(Number(state.filtering?.["min"]) / rate),
    });

    expect(priceUrl.parse("20", 4).filtering).toEqual({ min: 80 });
    expect(priceUrl.serialize({ filtering: { min: 80 } }, {}, 4)).toBe("20");
  });

  it("gives serialize undefined when an optional extra is left out", () => {
    const pageUrl = defineStateAdapter({
      features: ["pagination"] as const,
      parse: (raw: string, prefix?: string) => ({ pagination: { pageIndex: Number(raw.slice(prefix?.length ?? 0)) } }),
      serialize: (state, _defaults, prefix) => `${prefix ?? "none:"}${state.pagination?.pageIndex ?? 0}`,
    });
    const state = { pagination: { pageIndex: 2, pageSize: 20 } };
    expect(pageUrl.serialize(state, {})).toBe("none:2");
    expect(pageUrl.serialize(state, {}, "p")).toBe("p2");
  });

  it("ignores keys returned by parse that are not declared in adapter.features", () => {
    const onlySort = defineStateAdapter({
      features: ["sorting"] as const,
      parse(raw: RawSearch) {
        return {
          sorting: [{ id: first(raw.sort), desc: false }],
          // Stray key not in `features` must not override pagination
          pagination: { pageIndex: 99, pageSize: 99 },
        } as { sorting: { id: string; desc: boolean }[] };
      },
      serialize: (state) => state.sorting ?? [],
    });

    const resolved = onlySort.resolve(usersTable, { sort: "name" });
    expect(resolved.state.sorting).toEqual([{ id: "name", desc: false }]);
    expect(resolved.state.pagination).toEqual({ pageIndex: 0, pageSize: 20 });
  });

  it("works with client-only filtering tables too", () => {
    const clientTable = defineTable<User>()({
      getRowId: (u) => u.id,
      columns: (col) => [col.key("name", { sortable: true })],
      features: [
        sorting(),
        filtering({ initial: { q: "" }, rows: (u: User, f) => !f.q || u.name.includes(f.q) }),
      ],
    });
    const resolved = appTableUrl.resolve(clientTable, { sort: "name.desc", q: "ada" }, { parse: (r) => ({ q: first(r.q) }) });
    expect(resolved.state.sorting).toEqual([{ id: "name", desc: true }]);
    expect(resolved.state.filtering).toEqual({ q: "ada" });
  });

  describe("with an own __proto__ key in parsed JSON", () => {
    interface OptionalFilters {
      readonly q?: string;
      readonly role?: string;
    }
    const table = defineTable<User>()({
      getRowId: (u) => u.id,
      columns: (col) => [col.key("name")],
      features: [remoteFiltering<OptionalFilters>({ initial: {} }), remotePagination({ sizes: [20, 50] })],
    });
    const jsonAdapter = defineStateAdapter({
      features: ["filtering", "pagination"] as const,
      parse: (text: string) => JSON.parse(text),
      serialize: (state) => JSON.stringify(state),
    });

    it.each([
      ["adapter.resolve", (text: string) => jsonAdapter.resolve(table, text)],
      ["resolveTableState", (text: string) => resolveTableState(table, JSON.parse(text))],
    ])("%s drops the key and keeps the rest of the slice", (_name, resolve) => {
      const { state, request, requestKey } = resolve(
        '{"filtering":{"__proto__":{"q":"Ada"},"role":"admin"},"pagination":{"__proto__":{"extra":1},"pageIndex":2}}',
      );
      const clean = resolve('{"filtering":{"role":"admin"},"pagination":{"pageIndex":2}}');

      expect(Object.getPrototypeOf(state.filtering)).toBe(Object.prototype);
      expect(Object.getPrototypeOf(state.pagination)).toBe(Object.prototype);
      expect(state.filtering.q).toBeUndefined();
      expect(Object.keys(state.filtering)).toEqual(["role"]);
      expect(state).toEqual(clean.state);
      expect(request).toEqual(clean.request);
      expect(requestKey).toBe(clean.requestKey);
    });
  });
});

describe("filters a parser returns as undefined", () => {
  interface Item {
    readonly id: string;
    readonly price: number;
  }
  interface PriceFilters {
    readonly minPrice?: number;
  }
  const items: readonly Item[] = [
    { id: "cheap", price: 5 },
    { id: "dear", price: 50 },
  ];
  const base = { getRowId: (item: Item) => item.id, initialState: { filtering: { minPrice: 10 } } };
  const clientTable = defineTable<Item>()({
    ...base,
    columns: (col) => [col.key("id")],
    features: [filtering<PriceFilters, Item>({ rows: (item, f) => f.minPrice === undefined || item.price >= f.minPrice })],
  });
  const remoteTable = defineTable<Item>()({
    ...base,
    columns: (col) => [col.key("id")],
    features: [remoteFiltering<PriceFilters>()],
  });

  const priceUrl = defineStateAdapter({
    features: ["filtering"] as const,
    parse(search: string) {
      if (search === "") return { filtering: {} };
      const min = search.replace("minPrice=", "");
      return { filtering: { minPrice: min === "" ? undefined : Number(min) } };
    },
    serialize: (state) => {
      const min = state.filtering?.["minPrice"];
      return typeof min === "number" ? `minPrice=${min}` : "minPrice=";
    },
  });

  const bindTo = (def: typeof clientTable | typeof remoteTable, start: string) => {
    let search = start;
    const listeners = new Set<() => void>();
    let cached = priceUrl.resolve(def, search).state;
    const bind = bindGroup(priceUrl.features, {
      get: () => cached,
      set: (next: typeof cached) => {
        search = priceUrl.serialize(next, resolveTableState(def).state);
        cached = priceUrl.resolve(def, search).state;
        for (const listener of listeners) listener();
      },
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    });
    return { bind, search: () => search };
  };

  it.each([
    ["filtering", clientTable],
    ["remoteFiltering", remoteTable],
  ])("removes the default with %s, and keeps it for an omitted key", (_name, def) => {
    expect(priceUrl.resolve(def, "minPrice=").state.filtering).toStrictEqual({});
    expect(priceUrl.resolve(def, "").state.filtering).toStrictEqual({ minPrice: 10 });
    expect(priceUrl.resolve(def, "minPrice=20").state.filtering).toStrictEqual({ minPrice: 20 });
  });

  it("removes the default from the request", () => {
    expect(priceUrl.resolve(remoteTable, "minPrice=").request).toStrictEqual({ filtering: {} });
  });

  it("shows every row after unset on a bound client table", () => {
    const owner = bindTo(clientTable, "");
    const store = createTableStore(clientTable, { bind: owner.bind });
    expect(store.computeRows(items).rows.map((row) => row.id)).toEqual(["dear"]);

    store.filtering.unset("minPrice");

    expect(owner.search()).toBe("minPrice=");
    expect(store.filtering.get()).toStrictEqual({});
    expect(store.computeRows(items).rows.map((row) => row.id)).toEqual(["cheap", "dear"]);
  });

  it("drops the filter from a bound remote table's request after unset", () => {
    const owner = bindTo(remoteTable, "");
    const store = createTableStore(remoteTable, { bind: owner.bind });

    store.filtering.unset("minPrice");

    expect(owner.search()).toBe("minPrice=");
    expect(store.getRequest()).toStrictEqual({ filtering: {} });
  });

  it("still gives an undefined pageSize the table's default", () => {
    const pageUrl = defineStateAdapter({
      features: ["pagination"] as const,
      // The return type hides `pageSize`, as a loosely typed parser would.
      parse: (): { pagination: { pageIndex: number } } => {
        const page = { pageIndex: 1, pageSize: undefined };
        return { pagination: page };
      },
      serialize: () => "",
    });
    expect(pageUrl.resolve(ordersTable, "").state.pagination).toStrictEqual({ pageIndex: 1, pageSize: 10 });
  });
});

describe("curried defineStateAdapter", () => {
  const config = {
    features: ["filtering"] as const,
    parse: (q: string, role?: UsersFilters["role"]) => ({
      filtering: { q, ...(role ? { role } : {}) },
      // Not declared in `features`, so `resolve` must drop it.
      pagination: { pageIndex: 4 },
    }),
    serialize: (state: { readonly filtering?: UsersFilters }, defaults: { readonly filtering?: UsersFilters }) =>
      state.filtering?.q === defaults.filtering?.q ? "" : `q=${state.filtering?.q}`,
  };

  it("builds an adapter that behaves like the one-call form", () => {
    const curried = defineStateAdapter<{ readonly filtering: UsersFilters }>()(config);
    const direct = defineStateAdapter<
      readonly ["filtering"],
      string,
      string,
      UsersFilters["role"] | undefined,
      { readonly filtering: UsersFilters }
    >(config);

    const resolved = curried.resolve(usersTable, "ada", "admin");
    expect(resolved.state.filtering).toStrictEqual({ q: "ada", role: "admin" });
    expect(resolved.state.pagination.pageIndex).toBe(0);
    expect(resolved).toStrictEqual(direct.resolve(usersTable, "ada", "admin"));

    const defaults = usersTable.initialState;
    expect(curried.serialize(resolved.state, defaults)).toBe("q=ada");
    expect(curried.features).toStrictEqual(direct.features);
    expect(Object.isFrozen(curried)).toBe(true);
  });
});
