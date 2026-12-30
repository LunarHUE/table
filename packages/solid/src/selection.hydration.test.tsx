import { hydrate } from "@solidjs/web";
import { expect, it } from "vitest";
import { createSelectAll, createSelection, createTable, createTableRows, defineTable, selection, type StateOf } from "./index.js";
import { settle } from "./test/dom.js";

const def = defineTable<{ readonly id: string }>()({
  getRowId: (row) => row.id,
  columns: (col) => [col.key("id")],
  features: [selection()],
});

type Selection = StateOf<typeof def>["selection"];

it("hydrates the select-all and the summary from the server's selection, then follows the client's", async () => {
  Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe() {} } });
  const table = createTable(def, {
    bind: {
      selection: {
        get: (): Selection => ({ mode: "ids", ids: ["a", "b"] }),
        getServerSnapshot: (): Selection => ({ mode: "ids", ids: ["a"] }),
        set: () => {},
        subscribe: () => () => {},
      },
    },
  });
  const seen: string[] = [];
  const Bar = () => {
    const view = createTableRows(table, () => [{ id: "a" }, { id: "b" }]);
    const all = createSelectAll(table, () => view().rows);
    const summary = createSelection(table, view);
    const shown = () => {
      const text = `${String(all.checked)}:${String(all.indeterminate)}:${String(summary.count)}`;
      seen.push(text);
      return text;
    };
    return <p>{shown()}</p>;
  };
  const host = document.createElement("div");
  host.innerHTML = "<p _hk=0>false:true:1</p>";
  document.body.append(host);
  const paragraph = host.querySelector("p");
  const dispose = hydrate(() => <Bar />, host);
  expect(seen[0]).toBe("false:true:1");
  await settle();
  expect(host.querySelector("p")).toBe(paragraph);
  expect(host.textContent).toBe("true:false:2");
  dispose();
  host.remove();
});
