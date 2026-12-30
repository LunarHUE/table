import { createRoot, flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { createPagination, createSelectAll, createSelection, createTable, createTableRows } from "./index.js";
import { get, mount, settle } from "./test/dom.js";
import { makeDef, people } from "./test/fixture.js";

const setup = () =>
  createRoot(() => {
    const table = createTable(makeDef());
    const view = createTableRows(table, () => people);
    return {
      table,
      pager: createPagination(table, view),
      all: createSelectAll(table, () => view().rows),
      summary: createSelection(table, view),
    };
  });

const isGetter = (controls: object, key: string) => Object.getOwnPropertyDescriptor(controls, key)?.get !== undefined;

describe("createSelectAll and createSelection as getter objects", () => {
  // `test/dom` fails a test in which Solid logs a warning, such as STRICT_READ_UNTRACKED.
  it("takes all.toggle as a handler, without a warning, and updates the page", async () => {
    const table = createTable(makeDef());
    const Bar = () => {
      const view = createTableRows(table, () => people);
      const all = createSelectAll(table, () => view().rows);
      const summary = createSelection(table, view);
      return (
        <>
          <input type="checkbox" checked={all.checked} data-some={String(all.indeterminate)} onChange={all.toggle} />
          <button onClick={all.toggle}>Select page</button>
          <output>{`${String(summary.count)} ${summary.ids.join()}`}</output>
        </>
      );
    };
    const { host } = mount(() => <Bar />);
    const box = get(host, "input", HTMLInputElement);
    const output = get(host, "output", HTMLOutputElement);
    expect(output.textContent).toBe("0 ");
    table.selection.toggle("u1");
    await settle();
    expect(box.checked).toBe(false);
    expect(box.dataset["some"]).toBe("true");
    expect(output.textContent).toBe("1 u1");
    box.click();
    await settle();
    expect(box.checked).toBe(true);
    expect(output.textContent).toBe("2 u1,u2");
    // The clear hasn't reached Solid when the click comes, so `toggle` must ask the store.
    table.selection.clear();
    get(host, "button", HTMLButtonElement).click();
    expect(table.getFeatureState("selection")).toEqual({ mode: "ids", ids: ["u1", "u2"] });
    await settle();
    expect(output.textContent).toBe("2 u1,u2");
  });

  it("gives values as getters and commands as plain members, like createPagination", () => {
    const { pager, all, summary } = setup();
    expect(isGetter(pager, "pageIndex")).toBe(true);
    expect(isGetter(pager, "next")).toBe(false);
    expect(Object.keys(all)).toEqual(["checked", "indeterminate", "toggle"]);
    expect(Object.keys(all).filter((key) => isGetter(all, key))).toEqual(["checked", "indeterminate"]);
    expect(Object.keys(summary)).toEqual(["count", "visibleCount", "ids", "except", "target"]);
    expect(Object.keys(summary).every((key) => isGetter(summary, key))).toBe(true);
  });

  it("still answers the deprecated call with the same values", () => {
    const { table, all, summary } = setup();
    const { toggle } = all;
    expect(all()).toEqual({ checked: false, indeterminate: false, toggle });
    all().toggle();
    flush();
    expect(all()).toEqual({ checked: true, indeterminate: false, toggle });
    expect(all()).toEqual(Object.assign({}, all));
    expect(summary()).toEqual({ count: 2, visibleCount: 2, ids: ["u1", "u2"], except: [], target: { kind: "ids", ids: ["u1", "u2"] } });
    expect(summary()).toEqual(Object.assign({}, summary));
    table.selection.selectAllMatching();
    flush();
    expect(summary()).toEqual(Object.assign({}, summary));
    expect(summary.target).toEqual({ kind: "all", except: [] });
  });

  it("follows the deprecated call in JSX", async () => {
    const table = createTable(makeDef());
    const Bar = () => {
      const view = createTableRows(table, () => people);
      const all = createSelectAll(table, () => view().rows);
      const summary = createSelection(table, view);
      return (
        <button onClick={() => all().toggle()}>
          {String(all().checked)} {summary().count}
        </button>
      );
    };
    const { host } = mount(() => <Bar />);
    const button = get(host, "button", HTMLButtonElement);
    expect(button.textContent).toBe("false 0");
    button.click();
    await settle();
    expect(button.textContent).toBe("true 2");
  });
});
