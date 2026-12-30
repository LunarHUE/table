import { describe, expect, it, vi } from "vitest";
import { bindGroup } from "../bindings.js";
import type { ColumnInfo, RowLike } from "../contract.js";
import { defineTable } from "../define-table.js";
import { rowStagesOf } from "../feature.js";
import { resolveTableState } from "../state-adapter.js";
import { createTableStore } from "../store.js";
import { pagination } from "./pagination.js";
import { selection } from "./selection.js";
import { visibility } from "./visibility.js";
import {
  getSortDir,
  getSortIndex,
  remoteSorting,
  sortDir,
  sorting,
  type SortComparator,
  type SortingOptions,
  type SortingState,
} from "./sorting.js";

interface Person {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly age: number | null;
  readonly joined: Date | undefined;
  readonly active: boolean;
}

const day = (n: number) => new Date(Date.UTC(2026, 0, n));

const people: readonly Person[] = [
  { id: "a", name: "ada", email: "a@x", age: 36, joined: day(3), active: true },
  { id: "b", name: "Bob", email: "b@x", age: null, joined: day(1), active: false },
  { id: "c", name: "cara", email: "c@x", age: 29, joined: undefined, active: true },
  { id: "d", name: "Dan", email: "d@x", age: 36, joined: day(2), active: false },
  { id: "e", name: "eve", email: "e@x", age: Number.NaN, joined: new Date(Number.NaN), active: true },
];

const columns = [
  { id: "name", sortable: true, getValue: (row: Person) => row.name },
  { id: "email", getValue: (row: Person) => row.email },
  { id: "age", sortable: true, getValue: (row: Person) => row.age },
  { id: "joined", sortable: true, getValue: (row: Person) => row.joined },
  { id: "active", sortable: true, getValue: (row: Person) => row.active },
  { id: "mixed", sortable: true, getValue: (row: Person) => (row.active ? row.name : row.age) },
  { id: "actions", sortable: true },
] as const;

type Sort = readonly { readonly id: "name" | "age" | "joined" | "active" | "mixed" | "actions"; readonly desc: boolean }[];
const byLower: SortComparator = (a, b) => String(a).toLowerCase().localeCompare(String(b).toLowerCase(), "en");
const reversed: SortComparator = (a, b) => String(b).localeCompare(String(a), "en");
/** A row stage context reads no other feature. */
const noFeatures = (name: never) => name;

const makeTable = (options?: SortingOptions, initial?: Sort) =>
  createTableStore(
    defineTable<Person>()({
      getRowId: (row) => row.id,
      columns,
      features: [sorting(options)],
      ...(initial ? { initialState: { sorting: initial } } : {}),
    }),
  );

const makeRemote = (options?: Parameters<typeof remoteSorting>[0]) =>
  createTableStore(
    defineTable<Person>()({
      getRowId: (row) => row.id,
      columns,
      features: [remoteSorting(options)],
    }),
  );

const bindControlled = (state: SortingState) => ({ sorting: { kind: "controlled", state, onStateChange: () => {} } }) as const;

const ids = (table: ReturnType<typeof makeTable>, data: readonly Person[] = people) => table.computeRows(data).rows.map((row) => row.id);

describe("selectors", () => {
  const state: SortingState = [
    { id: "age", desc: true },
    { id: "name", desc: false },
  ];

  it("read a column's direction and place in the sort list", () => {
    expect(getSortDir(state, "age")).toBe("desc");
    expect(getSortDir(state, "name")).toBe("asc");
    expect(getSortDir(state, "email")).toBe(false);
    expect(getSortIndex(state, "name")).toBe(1);
    expect(getSortIndex(state, "email")).toBe(-1);
    expect(sortDir("age")(state)).toBe("desc");
  });
});

describe.each([
  ["sorting", makeTable],
  ["remoteSorting", makeRemote],
] as const)("%s api", (_, make) => {
  it("toggles a column from unsorted to ascending, descending and back", () => {
    const table = make();
    const dirs = [];
    for (let i = 0; i < 4; i++) {
      table.sorting.toggle("name");
      dirs.push(getSortDir(table.getFeatureState("sorting"), "name"));
    }
    expect(dirs).toEqual(["asc", "desc", false, "asc"]);
  });

  it("cycles between ascending and descending with enableRemoval: false", () => {
    const table = make({ enableRemoval: false });
    const dirs = [];
    for (let i = 0; i < 4; i++) {
      table.sorting.toggle("name");
      dirs.push(getSortDir(table.getFeatureState("sorting"), "name"));
    }
    expect(dirs).toEqual(["asc", "desc", "asc", "desc"]);
  });

  it("sorts by one column unless the write asks for multi", () => {
    const table = make();
    table.sorting.toggle("name");
    table.sorting.toggle("age");
    expect(table.getFeatureState("sorting")).toEqual([{ id: "age", desc: false }]);
    table.sorting.toggle("name", { multi: true });
    table.sorting.toggle("age", { multi: true });
    expect(table.getFeatureState("sorting")).toEqual([
      { id: "age", desc: true },
      { id: "name", desc: false },
    ]);
    table.sorting.toggle("age", { multi: true });
    expect(table.getFeatureState("sorting")).toEqual([{ id: "name", desc: false }]);
  });

  it("ignores multi writes when the feature has multi: false", () => {
    const table = make({ multi: false });
    table.sorting.toggle("name");
    table.sorting.toggle("age", { multi: true });
    expect(table.getFeatureState("sorting")).toEqual([{ id: "age", desc: false }]);
  });

  it("sets, replaces and clears", () => {
    const table = make();
    table.sorting.set("age", "desc");
    expect(table.getFeatureState("sorting")).toEqual([{ id: "age", desc: true }]);
    table.sorting.set("name", "asc", { multi: true });
    table.sorting.set("age", "asc", { multi: true });
    expect(table.getFeatureState("sorting")).toEqual([
      { id: "age", desc: false },
      { id: "name", desc: false },
    ]);
    table.sorting.set("age", null, { multi: true });
    expect(table.getFeatureState("sorting")).toEqual([{ id: "name", desc: false }]);
    table.sorting.set("name", null);
    expect(table.getFeatureState("sorting")).toEqual([]);
    const next: SortingState = [{ id: "joined", desc: true }];
    table.sorting.replace(next);
    expect(table.getFeatureState("sorting")).toBe(next);
    table.sorting.clear();
    expect(table.getFeatureState("sorting")).toEqual([]);
  });

  it("keeps the state object when a write changes nothing", () => {
    const table = make();
    table.sorting.set("age", "desc");
    const before = table.getFeatureState("sorting");
    table.sorting.set("age", "desc");
    table.sorting.set("email", null, { multi: true });
    expect(table.getFeatureState("sorting")).toBe(before);
  });

  it.each([
    ["by default", undefined, undefined],
    ["with a multi write", undefined, { multi: true }],
    ["with multi: false", { multi: false }, undefined],
    ["with multi: false and a multi write", { multi: false }, { multi: true }],
  ] as const)("keeps the sort when set takes out an unsorted column %s", (_case, options, write) => {
    const table = make(options);
    table.sorting.set("age", "desc");
    const before = table.getFeatureState("sorting");
    table.sorting.set("name", null, write);
    expect(before).toEqual([{ id: "age", desc: true }]);
    expect(table.getFeatureState("sorting")).toBe(before);
  });

  it("takes only the named column out of a longer sort without multi", () => {
    const table = make();
    table.sorting.replace([
      { id: "age", desc: true },
      { id: "name", desc: false },
      { id: "joined", desc: true },
    ]);
    table.sorting.set("name", null);
    expect(table.getFeatureState("sorting")).toEqual([
      { id: "age", desc: true },
      { id: "joined", desc: true },
    ]);
  });

  it("clears a longer sort when a toggle without multi unsorts a column", () => {
    const table = make();
    table.sorting.replace([
      { id: "age", desc: true },
      { id: "name", desc: false },
    ]);
    table.sorting.toggle("age");
    expect(table.getFeatureState("sorting")).toEqual([]);
  });

  it("drops ids of unknown and non-sortable columns, and repeats", () => {
    const table = make();
    const valid: SortingState = [{ id: "name", desc: false }];
    table.sorting.replace(valid);
    expect(table.getFeatureState("sorting")).toBe(valid);
    table.sorting.replace([
      { id: "email", desc: false },
      { id: "age", desc: true },
      { id: "gone", desc: false },
      { id: "age", desc: false },
    ]);
    expect(table.getFeatureState("sorting")).toEqual([{ id: "age", desc: true }]);
  });

  it("wakes only the columns whose direction changed", () => {
    const table = make();
    const name = vi.fn<() => void>();
    const email = vi.fn<() => void>();
    const age = vi.fn<() => void>();
    table.subscribeColumn("sorting", "name", name);
    table.subscribeColumn("sorting", "email", email);
    table.subscribeColumn("sorting", "age", age);
    table.sorting.toggle("name");
    table.flush();
    expect([name.mock.calls.length, email.mock.calls.length, age.mock.calls.length]).toEqual([1, 0, 0]);
    expect(table.getKeyedState("sorting", "name")).toBe("asc");
    table.sorting.toggle("age", { multi: true });
    table.flush();
    expect([name.mock.calls.length, email.mock.calls.length, age.mock.calls.length]).toEqual([1, 0, 1]);
    table.sorting.toggle("age");
    table.flush();
    expect([name.mock.calls.length, email.mock.calls.length, age.mock.calls.length]).toEqual([2, 0, 2]);
  });

  it("goes back to the first page in the same change", () => {
    const table = createTableStore(
      defineTable<Person>()({
        getRowId: (row) => row.id,
        columns,
        features: [make === makeTable ? sorting() : remoteSorting(), pagination()],
      }),
    );
    table.pagination.setPage(2);
    table.flush();
    const states: [SortingState, number][] = [];
    table.subscribeState(() => {
      const state = table.getState();
      states.push([state.sorting, state.pagination.pageIndex]);
    });
    table.sorting.toggle("name");
    table.flush();
    expect(states).toEqual([[[{ id: "name", desc: false }], 0]]);
  });

  it("keeps the page and an all-matching selection when a write changes nothing", () => {
    const table = createTableStore(
      defineTable<Person>()({
        getRowId: (row) => row.id,
        columns,
        features: [make === makeTable ? sorting() : remoteSorting(), pagination(), selection()],
      }),
    );
    const expectNoOp = (write: () => void) => {
      table.pagination.setPage(1);
      table.selection.selectAllMatching();
      const before = table.getState();
      write();
      expect(table.getState()).toBe(before);
    };
    expectNoOp(() => table.sorting.clear());
    expectNoOp(() => table.sorting.set("name", null));
    table.sorting.set("name", "asc");
    expectNoOp(() => table.sorting.set("name", "asc"));
    expectNoOp(() => table.sorting.set("age", null, { multi: true }));

    table.sorting.set("name", "desc");
    expect(table.getFeatureState("pagination").pageIndex).toBe(0);
  });

  it.each(["all-only", "always", "never"] as const)("goes to the first page and keeps the selection under %s", (resetOnRowsChange) => {
    const table = createTableStore(
      defineTable<Person>()({
        getRowId: (row) => row.id,
        columns,
        features: [make === makeTable ? sorting() : remoteSorting(), pagination(), selection({ resetOnRowsChange })],
      }),
    );
    const expectKept = (write: () => void) => {
      table.pagination.setPage(2);
      const before = table.getFeatureState("selection");
      write();
      expect(table.getFeatureState("pagination").pageIndex).toBe(0);
      expect(table.getFeatureState("selection")).toBe(before);
    };
    table.selection.toggle("a");
    expectKept(() => table.sorting.toggle("name"));
    table.selection.selectAllMatching();
    table.selection.toggle("b");
    expect(table.getFeatureState("selection")).toEqual({ mode: "all", except: ["b"] });
    expectKept(() => table.sorting.toggle("name"));
    expectKept(() => table.sorting.replace([{ id: "age", desc: true }]));
    expectKept(() => table.sorting.clear());
  });

  it("declares the order effect", () => {
    expect((make === makeTable ? sorting() : remoteSorting()).def.state?.rowsEffect).toBe("order");
  });
});

describe("sorting rows", () => {
  it("leaves rows alone without a sort, and omits sorting from the request", () => {
    const table = makeTable();
    expect(table.computeRows(people).rows.map((row) => row.original)).toEqual(people);
    expect(table.getRequest()).toEqual({});
    table.sorting.toggle("name");
    expect(table.getRequest()).toEqual({});
    expect(table.getRequestKey()).toBe("{}");
  });

  it("compares strings by code unit, in both directions", () => {
    const table = makeTable({}, [{ id: "name", desc: false }]);
    expect(ids(table)).toEqual(["b", "d", "a", "c", "e"]);
    table.sorting.toggle("name");
    expect(ids(table)).toEqual(["e", "c", "a", "d", "b"]);
  });

  it("puts null, undefined and NaN last by default, in either direction", () => {
    const table = makeTable({}, [{ id: "age", desc: false }]);
    expect(ids(table)).toEqual(["c", "a", "d", "b", "e"]);
    table.sorting.set("age", "desc");
    expect(ids(table)).toEqual(["a", "d", "c", "b", "e"]);
  });

  it("puts missing values first with nulls: first", () => {
    const table = makeTable({ nulls: "first" }, [{ id: "age", desc: true }]);
    expect(ids(table)).toEqual(["b", "e", "a", "d", "c"]);
  });

  it("compares dates and booleans", () => {
    const table = makeTable({}, [{ id: "joined", desc: false }]);
    expect(ids(table)).toEqual(["b", "d", "a", "c", "e"]);
    table.sorting.set("active", "asc");
    expect(ids(table)).toEqual(["b", "d", "a", "c", "e"]);
    table.sorting.set("active", "desc");
    expect(ids(table)).toEqual(["a", "c", "e", "b", "d"]);
  });

  it("breaks ties with later entries, then keeps the data order", () => {
    const table = makeTable({}, [{ id: "active", desc: false }]);
    expect(ids(table)).toEqual(["b", "d", "a", "c", "e"]);
    table.sorting.set("name", "desc", { multi: true });
    expect(ids(table)).toEqual(["d", "b", "e", "c", "a"]);
    table.sorting.replace([{ id: "actions", desc: true }]);
    expect(ids(table)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("uses a column's comparator in place of the built-in one", () => {
    const table = makeTable({ comparators: { name: byLower } }, [{ id: "name", desc: false }]);
    expect(ids(table)).toEqual(["a", "b", "c", "d", "e"]);
    table.sorting.toggle("name");
    expect(ids(table)).toEqual(["e", "d", "c", "b", "a"]);
  });

  describe("with a compare on the column", () => {
    const byName = vi.fn<(a: string, b: string) => number>((a, b) => a.localeCompare(b, "en"));
    const byDistanceFrom30 = vi.fn<(a: number, b: number) => number>((a, b) => Math.abs(a - 30) - Math.abs(b - 30));
    const makeCompared = (options?: SortingOptions) =>
      createTableStore(
        defineTable<Person>()({
          getRowId: (row) => row.id,
          columns: (col) => [
            col.key("name", { sortable: true, compare: byName }),
            col.key("email", { compare: byName }),
            col.accessor("years", (row) => row.age, { sortable: true, compare: byDistanceFrom30 }),
            col.key("active", { sortable: true }),
          ],
          features: [sorting(options)],
        }),
      );
    const sorted = (table: ReturnType<typeof makeCompared>) => table.computeRows(people).rows.map((row) => row.id);

    it("uses it in both directions, and passes only the two values", () => {
      const table = makeCompared();
      table.sorting.set("name", "asc");
      byName.mockClear();
      expect(sorted(table)).toEqual(["a", "b", "c", "d", "e"]);
      expect(byName.mock.calls.length).toBeGreaterThan(0);
      expect(byName.mock.calls.every((args) => args.length === 2)).toBe(true);
      table.sorting.set("name", "desc");
      expect(sorted(table)).toEqual(["e", "d", "c", "b", "a"]);
    });

    it("prefers it to the column's entry in comparators, which other columns still use", () => {
      const table = makeCompared({ comparators: { name: reversed, active: reversed } });
      table.sorting.set("name", "asc");
      expect(sorted(table)).toEqual(["a", "b", "c", "d", "e"]);
      table.sorting.set("active", "asc");
      expect(sorted(table)).toEqual(["a", "c", "e", "b", "d"]);
    });

    it.each([
      ["last", "asc", ["c", "a", "d", "b", "e"]],
      ["last", "desc", ["a", "d", "c", "b", "e"]],
      ["first", "asc", ["b", "e", "c", "a", "d"]],
      ["first", "desc", ["b", "e", "a", "d", "c"]],
    ] as const)("never passes it missing values, with nulls %s and %s", (nulls, dir, expected) => {
      const table = makeCompared({ nulls });
      table.sorting.set("years", dir);
      byDistanceFrom30.mockClear();
      expect(sorted(table)).toEqual(expected);
      expect(byDistanceFrom30.mock.calls.flat().every((value) => value === 29 || value === 36)).toBe(true);
    });

    it("doesn't make a column sortable", () => {
      const table = makeCompared();
      table.sorting.replace([{ id: "email", desc: true }]);
      expect(table.getFeatureState("sorting")).toEqual([]);
    });
  });

  describe.each(["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__"])("with a column id of %s", (id) => {
    const sortById = (comparators: Readonly<Record<string, SortComparator>>, desc: boolean) => {
      const table = createTableStore(
        defineTable<Person>()({
          getRowId: (row) => row.id,
          columns: [{ id, sortable: true, getValue: (row: Person) => row.name }],
          features: [sorting({ comparators })],
          initialState: { sorting: [{ id, desc }] },
        }),
      );
      return table.computeRows(people).rows.map((row) => row.id);
    };

    it("uses the built-in comparator when the column has none of its own", () => {
      expect(sortById({}, false)).toEqual(["b", "d", "a", "c", "e"]);
      expect(sortById({ name: byLower }, true)).toEqual(["e", "c", "a", "d", "b"]);
    });

    it("uses the column's own comparator", () => {
      // The computed key makes "__proto__" an own property instead of setting the prototype.
      expect(sortById({ [id]: byLower }, false)).toEqual(["a", "b", "c", "d", "e"]);
    });
  });

  it("breaks no ties with a second column when multi is false", () => {
    const table = makeTable({ multi: false }, [
      { id: "active", desc: false },
      { id: "name", desc: true },
    ]);
    expect(ids(table)).toEqual(["b", "d", "a", "c", "e"]);
  });

  it("orders values of different types by type name", () => {
    const table = makeTable({}, [{ id: "mixed", desc: false }]);
    expect(ids(table)).toEqual(["d", "a", "c", "e", "b"]);
  });

  it("moves detail rows with the row above them, and returns the same rows when the order holds", () => {
    const n = { id: "n", sortable: true, getValue: (row: { n: number }) => row.n };
    const rows: readonly RowLike[] = [
      { kind: "detail", id: "lead", index: 0, depth: 0, parentId: "x", original: null },
      { kind: "data", id: "b", index: 1, depth: 0, parentId: null, original: { n: 2 } },
      { kind: "detail", id: "b", index: 2, depth: 0, parentId: "b", original: { n: 2 } },
      { kind: "data", id: "a", index: 3, depth: 0, parentId: null, original: { n: 1 } },
    ];
    const feature = sorting();
    const run = rowStagesOf(feature)[0]?.run;
    const out = run?.(rows, {
      state: [{ id: "n", desc: false }],
      options: feature.options,
      columns: [n],
      getFeatureState: noFeatures,
    });
    expect(out?.map((row) => `${row.kind}:${row.id}`)).toEqual(["detail:lead", "data:a", "data:b", "detail:b"]);
    const inOrder = rows.slice(3);
    const same = run?.(inOrder, {
      state: [{ id: "n", desc: false }],
      options: feature.options,
      columns: [n],
      getFeatureState: noFeatures,
    });
    expect(same).toBe(inOrder);
  });
});

describe.each([
  ["sorting", sorting],
  ["remoteSorting", remoteSorting],
] as const)("%s with multi: false", (_, feature) => {
  const two = [
    { id: "name", desc: false },
    { id: "age", desc: true },
  ] as const;
  const first = [{ id: "name", desc: false }];
  const define = (initial: Sort = []) =>
    defineTable<Person>()({
      getRowId: (row) => row.id,
      columns,
      features: [feature({ multi: false })],
      initialState: { sorting: initial },
    });

  it("keeps the first column of a replace", () => {
    const table = createTableStore(define());
    table.sorting.replace(two);
    expect(table.getFeatureState("sorting")).toEqual(first);
  });

  it("keeps the first column of initialState", () => {
    expect(createTableStore(define(two)).getFeatureState("sorting")).toEqual(first);
    expect(resolveTableState(define(two)).state.sorting).toEqual(first);
  });

  it("keeps the first column of an external binding", () => {
    const table = createTableStore(define(), {
      bind: { sorting: { kind: "external", get: () => two, set: () => {}, subscribe: () => () => {} } },
    });
    expect(table.getFeatureState("sorting")).toEqual(first);
  });

  it("keeps the first column of a controlled binding", () => {
    const table = createTableStore(define(), { bind: { sorting: { kind: "controlled", state: two, onStateChange: () => {} } } });
    expect(table.getFeatureState("sorting")).toEqual(first);
  });

  it("keeps the first column resolveTableState is given", () => {
    expect(resolveTableState(define(), { sorting: two }).state.sorting).toEqual(first);
  });

  it("keeps the first column that can sort, past stale and non-sortable ids", () => {
    const table = createTableStore(define());
    table.sorting.replace([{ id: "gone", desc: false }, { id: "email", desc: false }, ...two]);
    expect(table.getFeatureState("sorting")).toEqual(first);
  });

  it("keeps the state object when one column is sorted", () => {
    const table = createTableStore(define());
    const one: SortingState = [{ id: "age", desc: true }];
    table.sorting.replace(one);
    expect(table.getFeatureState("sorting")).toBe(one);
  });
});

describe.each([
  ["sorting", sorting],
  ["remoteSorting", remoteSorting],
] as const)("%s when its owner changes the sort", (_, feature) => {
  const byName = { id: "name", desc: false } as const;
  const start: SortingState = [byName];
  // An owner such as a URL can name any column, so the ids are plain strings here.
  const anyColumns: readonly ColumnInfo[] = columns;
  const def = defineTable<Person>()({
    getRowId: (row) => row.id,
    columns: anyColumns,
    features: [feature(), pagination(), selection()],
  });

  /** An external owner of the sort. `emit` is a change the owner makes itself. */
  const makeOwner = () => {
    let value = start;
    const listeners = new Set<() => void>();
    return {
      get: () => value,
      set: vi.fn<(next: SortingState) => void>(),
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      emit: (next: SortingState) => {
        value = next;
        listeners.forEach((listener) => listener());
      },
    };
  };

  const external = () => {
    const owner = makeOwner();
    return { table: createTableStore(def, { bind: { sorting: owner } }), change: owner.emit };
  };
  const externalGroup = () => {
    const owner = makeOwner();
    const bind = bindGroup(["sorting"] as const, {
      get: () => ({ sorting: owner.get() }),
      set: (next: { readonly sorting: SortingState }) => owner.set(next.sorting),
      subscribe: owner.subscribe,
    });
    return { table: createTableStore(def, { bind }), change: owner.emit };
  };
  const controlled = () => {
    const table = createTableStore(def, { bind: bindControlled(start) });
    const change = (state: SortingState) => {
      table.updateOptions({ bind: bindControlled(state) });
      table.flush();
    };
    return { table, change };
  };

  describe.each([
    ["an external", external],
    ["an external group", externalGroup],
    ["a controlled", controlled],
  ] as const)("through %s binding", (_kind, make) => {
    const setup = () => {
      const { table, change } = make();
      table.subscribeState(() => {});
      table.pagination.setPage(3);
      table.selection.selectAllMatching();
      return { table, change };
    };

    it.each<[string, SortingState]>([
      ["a duplicate", [byName, byName]],
      ["an unknown column", [byName, { id: "missing", desc: false }]],
      ["a column that can't sort", [{ id: "email", desc: true }, byName]],
    ])("keeps the page and the all-matching selection when the owner only adds %s", (_entry, next) => {
      const { table, change } = setup();
      change(next);
      // The way back compares a list `normalize` cuts with one it leaves alone.
      change([byName]);
      expect(table.getFeatureState("sorting")).toEqual(start);
      expect(table.getFeatureState("pagination").pageIndex).toBe(3);
      expect(table.getFeatureState("selection")).toEqual({ mode: "all", except: [] });
    });

    it("goes to the first page and keeps the all-matching selection when the sort changes", () => {
      const { table, change } = setup();
      table.selection.toggle("b");
      change([{ id: "missing", desc: false }, { id: "age", desc: true }]);
      expect(table.getFeatureState("sorting")).toEqual([{ id: "age", desc: true }]);
      expect(table.getFeatureState("pagination").pageIndex).toBe(0);
      expect(table.getFeatureState("selection")).toEqual({ mode: "all", except: ["b"] });
    });

    it("goes to the first page and keeps the all-matching selection when the table writes the sort", () => {
      const { table } = setup();
      table.sorting.toggle("age");
      expect(table.getFeatureState("pagination").pageIndex).toBe(0);
      expect(table.getFeatureState("selection")).toEqual({ mode: "all", except: [] });
    });
  });

  it("keeps the state object it read before the first listener came", () => {
    const { table, change } = external();
    table.subscribeState(() => {})();
    change([byName, byName]);
    const before = table.getFeatureState("sorting");
    table.subscribeState(() => {});
    expect(table.getFeatureState("sorting")).toBe(before);
  });
});

describe("remoteSorting", () => {
  it("sends one column in the request with multi: false", () => {
    const table = makeRemote({ multi: false });
    table.sorting.replace([
      { id: "name", desc: false },
      { id: "age", desc: true },
    ]);
    expect(table.getRequest()).toEqual({ sorting: [{ id: "name", desc: false }] });
  });

  it("puts the sort list in the request and leaves the rows in data order", () => {
    const table = makeRemote();
    expect(table.getRequest()).toEqual({ sorting: [] });
    table.sorting.toggle("name");
    table.sorting.toggle("age", { multi: true });
    expect(table.getRequest()).toEqual({
      sorting: [
        { id: "name", desc: false },
        { id: "age", desc: false },
      ],
    });
    expect(table.getRequestKey()).toBe('{"sorting":[{"desc":false,"id":"name"},{"desc":false,"id":"age"}]}');
    expect(table.computeRows(people).rows.map((row) => row.id)).toEqual(["a", "b", "c", "d", "e"]);
  });

  describe("with omitColumns", () => {
    const byAge = { id: "age", desc: true } as const;
    const byName = { id: "name", desc: false } as const;
    const def = defineTable<Person>()({
      getRowId: (row) => row.id,
      columns,
      features: [remoteSorting(), visibility()],
      initialState: { sorting: [byAge, byName] },
    });

    it("leaves omitted columns out of the request and its key, and keeps them in the state", () => {
      const table = createTableStore(def, { omitColumns: ["age"] });
      expect(table.getRequest().sorting).toEqual([byName]);
      expect(table.getRequestKey()).toBe('{"sorting":[{"desc":false,"id":"name"}]}');
      expect(table.getFeatureState("sorting")).toEqual([byAge, byName]);
    });

    it("sorts by the column again, in its old place, once it is allowed", () => {
      const table = createTableStore(def);
      const key = table.getRequestKey();
      table.updateOptions({ omitColumns: ["age", "name"] });
      expect(table.getRequest().sorting).toEqual([]);
      table.updateOptions({ omitColumns: [] });
      expect(table.getRequest().sorting).toEqual([byAge, byName]);
      expect(table.getRequestKey()).toBe(key);
    });

    it("keeps an omitted sort when another column is added to the sort", () => {
      const table = createTableStore(def, { omitColumns: ["age"] });
      table.sorting.set("joined", "asc", { multi: true });
      expect(table.getRequest().sorting).toEqual([byName, { id: "joined", desc: false }]);
      expect(table.getFeatureState("sorting")).toEqual([byAge, byName, { id: "joined", desc: false }]);
    });

    it("wakes request listeners on flush, and only when a sorted column is omitted or allowed", () => {
      const table = createTableStore(def);
      const listener = vi.fn<() => void>();
      const stop = table.subscribeRequest(listener);
      const request = table.getRequest();
      table.updateOptions({ omitColumns: ["email"] });
      table.flush();
      expect(listener).not.toHaveBeenCalled();
      expect(table.getRequest()).toBe(request);

      table.updateOptions({ omitColumns: ["email", "age"] });
      expect(listener).not.toHaveBeenCalled();
      table.flush();
      expect(listener).toHaveBeenCalledTimes(1);
      table.updateOptions({ omitColumns: [] });
      table.flush();
      expect(listener).toHaveBeenCalledTimes(2);

      stop();
      table.updateOptions({ omitColumns: ["age"] });
      table.flush();
      expect(listener).toHaveBeenCalledTimes(2);
    });

    it("marks rows fetched before the column was omitted as stale", () => {
      const table = createTableStore(def);
      const requestKey = table.getRequestKey();
      expect(table.computeRows(people, { requestKey }).isStale).toBe(false);
      table.updateOptions({ omitColumns: ["age"] });
      expect(table.computeRows(people, { requestKey }).isStale).toBe(true);
      expect(table.computeServerRows(people, { requestKey }).isStale).toBe(true);
    });

    it("leaves them out of the server request, read from the server snapshot", () => {
      const table = createTableStore(def, {
        omitColumns: ["age"],
        bind: { sorting: { get: () => [byAge], getServerSnapshot: () => [byAge, byName], set: () => {}, subscribe: () => () => {} } },
      });
      expect(table.getServerRequest().sorting).toEqual([byName]);
      expect(table.getServerRequestKey()).toBe('{"sorting":[{"desc":false,"id":"name"}]}');
      expect(table.getServerFeatureState("sorting")).toEqual([byAge, byName]);
      expect(table.getRequest().sorting).toEqual([]);
    });

    it("gives the server and client the same request object", () => {
      const table = createTableStore(def, { omitColumns: ["age"] });
      expect(table.getRequest()).toBe(table.getServerRequest());
    });

    it("still sends a column that only visibility hides", () => {
      const table = createTableStore(def);
      table.visibility.set("age", false);
      expect(table.getRequest().sorting).toEqual([byAge, byName]);
    });

    it("isn't known to resolveTableState, which keeps every sort", () => {
      expect(resolveTableState(def).request.sorting).toEqual([byAge, byName]);
    });
  });

  it("has no row stage", () => {
    expect(remoteSorting().def.rowStage).toBeUndefined();
    expect(sorting().def.request).toBeUndefined();
  });
});
