import { hydrate } from "@solidjs/web";
import { flush } from "solid-js";
import { expect, it } from "vitest";
import { createFilterDraftState, createTable, defineTable, remoteFiltering } from "./index.js";
import { settle } from "./test/dom.js";

const def = defineTable<{ readonly id: string }>()({
  getRowId: (row) => row.id,
  columns: (col) => [col.key("id")],
  features: [remoteFiltering({ initial: { q: "" } })],
});

it("hydrates from the server's filters, then follows the client's and the draft", async () => {
  Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe() {} } });
  const table = createTable(def, {
    bind: {
      filtering: {
        get: () => ({ q: "client" }),
        getServerSnapshot: () => ({ q: "server" }),
        set: () => {},
        subscribe: () => () => {},
      },
    },
  });
  const seen: string[] = [];
  let draft: ReturnType<typeof createFilterDraftState<{ q: string }>> | undefined;
  const Filter = () => {
    const state = createFilterDraftState(table);
    draft = state;
    const shown = () => {
      const { q } = state.value();
      seen.push(q);
      return q;
    };
    return <p>{shown()}</p>;
  };
  const host = document.createElement("div");
  host.innerHTML = "<p _hk=0>server</p>";
  document.body.append(host);
  const paragraph = host.querySelector("p");
  const dispose = hydrate(() => <Filter />, host);
  expect(seen[0]).toBe("server");
  await settle();
  expect(host.querySelector("p")).toBe(paragraph);
  expect(host.textContent).toBe("client");
  draft?.set("q", "draft");
  flush();
  expect(host.textContent).toBe("draft");
  dispose();
  host.remove();
});
