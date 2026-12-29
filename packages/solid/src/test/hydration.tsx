import { For } from "solid-js";
import { createFeatureState, createTable, createTableRows, type StateOf } from "../index.js";
import { makeDef, people } from "./fixture.js";

type Def = ReturnType<typeof makeDef>;
export type Sorting = StateOf<Def>["sorting"];

const ascending: Sorting = [{ id: "name", desc: false }];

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
      pagination: {
        get: () => ({ pageIndex: 0, pageSize: 5 }),
        set: () => {},
        subscribe: () => () => {},
      },
    },
  });
  return { table, listeners };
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
