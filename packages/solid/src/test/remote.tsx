import { createEffect, createMemo, Errored, For, isPending, Loading, onCleanup, refresh, untrack, type Accessor } from "solid-js";
import {
  createPagination,
  createTable,
  createTableRequest,
  createTableRequestKey,
  createTableRows,
  defineTable,
  remotePagination,
  remoteSorting,
  type RequestOf,
  type TableRowsView,
  type TableStore,
} from "../index.js";

// The README's async memo recipe, run by the DOM, server and hydration
// tests. Change both together.

export interface Run {
  readonly id: string;
}

export const runsTable = defineTable<Run>()({
  getRowId: (run) => run.id,
  columns: (col) => [col.key("id", { sortable: true })],
  features: [remoteSorting(), remotePagination()],
  initialState: { pagination: { pageIndex: 0, pageSize: 2 } },
});

export type RunsRequest = RequestOf<typeof runsTable>;

export interface RunsPage {
  readonly rows: readonly Run[];
  readonly total: number;
}

export type FetchRuns = (request: RunsRequest, signal: AbortSignal) => Promise<RunsPage>;

export interface RunsProps {
  readonly table?: TableStore<typeof runsTable> | undefined;
  readonly fetchRuns: FetchRuns;
  /** Receives a function that asks for the current page again, as an app does after deleting rows. */
  readonly onReload?: ((reload: () => void) => void) | undefined;
}

export function Runs(props: RunsProps) {
  const table = untrack(() => props.table) ?? createTable(runsTable);
  const request = createTableRequest(table);
  const requestKey = createTableRequestKey(table);
  const remote = createMemo(async () => {
    const key = requestKey();
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    const page = await props.fetchRuns(untrack(request), controller.signal);
    return { ...page, key };
  });
  const view = createTableRows(
    table,
    () => remote().rows,
    () => ({ totalCount: remote().total, requestKey: remote().key }),
  );
  untrack(() => props.onReload)?.(() => refresh(remote));
  return (
    <Errored
      fallback={(error, reset) => (
        <p role="alert">
          {String(error())}
          <button type="button" onClick={reset}>
            Retry
          </button>
        </p>
      )}
    >
      <Loading fallback={<p>Loading</p>}>
        <RunsPageView table={table} view={view} />
      </Loading>
    </Errored>
  );
}

function RunsPageView(props: { readonly table: TableStore<typeof runsTable>; readonly view: Accessor<TableRowsView<Run>> }) {
  const view = untrack(() => props.view);
  const pager = createPagination(untrack(() => props.table), view);
  createEffect(
    () => ({ page: pager.pageIndex, last: Math.max(0, pager.pageCount - 1) }),
    ({ page, last }) => {
      if (page > last) pager.setPage(last);
    },
  );
  return (
    <section aria-busy={isPending(view) ? "true" : "false"}>
      <ul>
        <For each={view().rows}>{(row) => <li>{row.id}</li>}</For>
      </ul>
      <p class="page">{`${pager.pageIndex + 1}/${pager.pageCount}`}</p>
      <button type="button" class="next" disabled={!pager.canNext} onClick={pager.next}>
        Next
      </button>
    </section>
  );
}
