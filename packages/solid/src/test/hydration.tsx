import { createEffect, For } from "solid-js";
import {
  Cell,
  createFeatureState,
  createHeaderGroups,
  createStorageBinding,
  createTable,
  createTableRequest,
  createTableRows,
  createVisibleColumns,
  Header,
  type StateOf,
} from "../index.js";
import { makeDef, people } from "./fixture.js";

type Def = ReturnType<typeof makeDef>;
export type Sorting = StateOf<Def>["sorting"];

const ascending: Sorting = [{ id: "name", desc: false }];

/** Keeps every row on one page, as `serverMarkup` has them. */
const onePage = {
  get: () => ({ pageIndex: 0, pageSize: 5 }),
  set: () => {},
  subscribe: () => () => {},
};

/** A table whose sort lives outside it: ascending on the server, and what `read` returns on the client. */
export function sortedTable(read: () => Sorting) {
  const listeners = new Set<() => void>();
  let written: Sorting | undefined;
  const table = createTable(makeDef(), {
    bind: {
      sorting: {
        get: () => written ?? read(),
        getServerSnapshot: () => ascending,
        set: (next: Sorting) => {
          written = next;
          listeners.forEach((listener) => listener());
        },
        subscribe: (listener: () => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
      pagination: onePage,
    },
  });
  return { table, listeners };
}

const isSorting = (value: unknown): value is Sorting => Array.isArray(value);

/** A table that keeps its sort in `localStorage` under `key`, ascending on the server. */
export function storedTable(key: string) {
  const sorting = createStorageBinding(key, {
    fallback: ascending,
    parse: (saved): Sorting => (isSorting(saved) ? saved : []),
  });
  return createTable(makeDef(), { bind: { sorting, pagination: onePage } });
}

const firstThree = people.slice(0, 3);

export function SortedNames(props: { readonly table: ReturnType<typeof sortedTable>["table"] }) {
  const sorting = createFeatureState(props.table, "sorting");
  const view = createTableRows(props.table, () => firstThree);
  return (
    <section>
      <p>{sorting()[0]?.desc === true ? "descending" : "ascending"}</p>
      <ul>
        <For each={view().rows}>{(row) => <li>{row.original.name}</li>}</For>
      </ul>
    </section>
  );
}

/**
 * What the server renders for `SortedNames`. The server and browser builds of
 * Solid can't load in one test run, so the server test checks this markup and
 * the hydration test starts from it.
 */
export const serverMarkup =
  "<section _hk=0><p>ascending</p><ul><li _hk=100>Ada</li><li _hk=110>Bea</li><li _hk=120>Cal</li></ul></section>";

/** A table with plain `<For>` loops, which gives `onRequest` each request as an app that fetches would see it. */
export function HydratedTable(props: { readonly onRequest?: ((request: object) => void) | undefined }) {
  const table = createTable(makeDef());
  const request = createTableRequest(table);
  createEffect(request, (next) => props.onRequest?.(next));
  const headerGroups = createHeaderGroups(table);
  const columns = createVisibleColumns(table);
  const view = createTableRows(table, () => people);
  return (
    <table>
      <thead>
        <For each={headerGroups()}>
          {(group) => (
            <tr>
              <For each={group.headers}>
                {(header) => (
                  <th>
                    <Header table={table} header={header} />
                  </th>
                )}
              </For>
            </tr>
          )}
        </For>
      </thead>
      <tbody>
        <For each={view().rows}>
          {(row) => (
            <tr>
              <For each={columns()}>
                {(column) => (
                  <td>
                    <Cell table={table} row={row} column={column} />
                  </td>
                )}
              </For>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  );
}
