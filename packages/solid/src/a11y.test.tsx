import { createRoot, flush, For, Show } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createColumnResize, type ColumnResizeOptions } from "./a11y.js";
import {
  columnLayout,
  columnSizeVars,
  createTable,
  createVisibleColumns,
  defineTable,
  type ColumnLayoutState,
  type ColumnViewInfo,
} from "./index.js";
import { get, mount, settle } from "./test/dom.js";

interface User {
  readonly id: string;
  readonly name: string;
  readonly age: number;
}

const usersTable = defineTable<User>()({
  getRowId: (user) => user.id,
  columns: (col) => [col.key("name", { label: "Name" }), col.key("age")],
  features: [columnLayout()],
  initialState: { columnLayout: { hidden: [], order: [], pinned: { start: ["name", "age"], end: [] }, sizes: { name: 200 } } },
});

const widthVar = (id: string): string => `var(--col-${id}-size, 150px)`;

/** The sticky offset of a column pinned to the start: the widths before it, as CSS adds them. */
const offset = (columns: readonly ColumnViewInfo[], column: ColumnViewInfo): string =>
  `calc(${["0px", ...columns.filter((other) => other.order < column.order).map((other) => widthVar(other.id))].join(" + ")})`;

/** Renders a header row with a handle per column, and counts the writes to `columnLayout`. */
const setup = (options?: ColumnResizeOptions) => {
  const table = createRoot(() => createTable(usersTable));
  const writes: ColumnLayoutState["sizes"][] = [];
  table.subscribeFeature("columnLayout", () => writes.push(table.getState().columnLayout.sizes));
  const { host, dispose } = mount(() => {
    const columns = createVisibleColumns(table);
    const resize = createColumnResize(table, options);
    return (
      <div class="frame" style={{ ...columnSizeVars(columns()), ...resize.previewVars() }}>
        <For each={columns()} keyed={(column) => column.id}>
          {(column) => (
            <div data-col={column().id} style={{ left: offset(columns(), column()), width: widthVar(column().id) }}>
              <span {...resize.handleProps(column())} />
            </div>
          )}
        </For>
      </div>
    );
  });
  const frame = get(host, ".frame", HTMLElement);
  const handle = (id: string) => get(host, `[data-col="${id}"] [role="separator"]`, HTMLElement);
  return {
    table,
    writes,
    dispose,
    handle,
    cell: (id: string) => get(host, `[data-col="${id}"]`, HTMLElement),
    width: (id: string) => frame.style.getPropertyValue(`--col-${id}-size`),
    now: (id: string) => handle(id).getAttribute("aria-valuenow"),
  };
};

const point = (target: EventTarget, type: string, clientX = 0, init?: PointerEventInit): PointerEvent => {
  const event = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, clientX, ...init });
  target.dispatchEvent(event);
  flush();
  return event;
};

const press = (target: EventTarget, key: string, init?: KeyboardEventInit): KeyboardEvent => {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key, ...init });
  target.dispatchEvent(event);
  return event;
};

// jsdom has no pointer capture.
const capture = vi.fn<(pointerId: number) => void>();

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: capture });
});

afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, "setPointerCapture");
  capture.mockReset();
});

describe("createColumnResize", () => {
  it("describes each handle as a focusable separator", () => {
    const { handle } = setup({ min: 60, max: 400 });
    const attributes = (id: string) => Object.fromEntries([...handle(id).attributes].map((a) => [a.name, a.value]));
    expect(attributes("name")).toMatchObject({
      role: "separator",
      tabindex: "0",
      "aria-label": "Resize Name",
      "aria-orientation": "vertical",
      "aria-valuemin": "60",
      "aria-valuemax": "400",
      "aria-valuenow": "200",
    });
    expect(attributes("age")).toMatchObject({ "aria-label": "Resize age", "aria-valuenow": "150" });
  });

  it("leaves out aria-valuemax without an upper limit", () => {
    const { handle } = setup({ max: Number.POSITIVE_INFINITY });
    expect(handle("name").hasAttribute("aria-valuemax")).toBe(false);
    expect(handle("name").getAttribute("aria-valuemin")).toBe("40");
  });

  it("previews a drag and commits once on release", async () => {
    const { handle, now, width, writes } = setup();
    const name = handle("name");
    expect(point(name, "pointerdown", 100).defaultPrevented).toBe(true);
    expect(capture).toHaveBeenCalledWith(1);
    point(name, "pointermove", 130);
    point(name, "pointermove", 150);
    expect(width("name")).toBe("250px");
    expect(now("name")).toBe("250");
    expect(now("age")).toBe("150");
    await settle();
    expect(writes).toEqual([]);

    point(name, "pointerup", 150);
    await settle();
    expect(writes).toEqual([{ name: 250 }]);
    expect(width("name")).toBe("250px");
    expect(now("name")).toBe("250");
    point(name, "pointermove", 300);
    expect(width("name")).toBe("250px");
    expect(handle("name")).toBe(name);
  });

  it("feeds the variables that sticky offsets add up", () => {
    const { cell, handle, width } = setup();
    const left = cell("age").style.left;
    expect(left).toContain("var(--col-name-size, 150px)");
    point(handle("name"), "pointerdown");
    point(handle("name"), "pointermove", 25);
    expect(width("name")).toBe("225px");
    expect(cell("age").style.left).toBe(left);
  });

  it.each(["pointercancel", "lostpointercapture"])("restores the width on %s", async (type) => {
    const { handle, now, width, writes } = setup();
    for (const [id, before] of [["name", "200px"], ["age", ""]] as const) {
      const start = now(id);
      point(handle(id), "pointerdown");
      point(handle(id), "pointermove", 40);
      expect(width(id)).not.toBe(before);
      point(handle(id), type, 40);
      expect(width(id)).toBe(before);
      expect(now(id)).toBe(start);
      point(handle(id), "pointerup", 40);
    }
    await settle();
    expect(writes).toEqual([]);
  });

  it("keeps a drag within the limits", async () => {
    const { handle, now, writes } = setup({ min: 60, max: 400 });
    point(handle("name"), "pointerdown");
    point(handle("name"), "pointermove", 900);
    expect(now("name")).toBe("400");
    point(handle("name"), "pointermove", -900);
    expect(now("name")).toBe("60");
    point(handle("name"), "pointerup", -900);
    await settle();
    expect(writes).toEqual([{ name: 60 }]);
  });

  it("drags an unsized column from defaultSize, and a click sizes nothing", async () => {
    const { handle, now, writes } = setup({ defaultSize: 120 });
    point(handle("age"), "pointerdown");
    point(handle("age"), "pointerup");
    await settle();
    expect(writes).toEqual([]);
    point(handle("age"), "pointerdown");
    point(handle("age"), "pointermove", 10);
    expect(now("age")).toBe("130");
    point(handle("age"), "pointerup", 10);
    await settle();
    expect(writes).toEqual([{ name: 200, age: 130 }]);
  });

  it("ignores other buttons, other pointers and a second drag", () => {
    const { handle, now } = setup();
    point(handle("name"), "pointerdown", 0, { button: 2 });
    point(handle("name"), "pointermove", 30);
    expect(now("name")).toBe("200");
    point(handle("name"), "pointerdown");
    point(handle("age"), "pointerdown", 0, { pointerId: 2 });
    point(handle("age"), "pointermove", 30, { pointerId: 2 });
    expect(now("name")).toBe("200");
    expect(now("age")).toBe("150");
    point(handle("name"), "pointermove", 30);
    expect(now("name")).toBe("230");
  });

  it("drops a drag when its owner goes away", async () => {
    const { dispose, handle, writes } = setup();
    point(handle("name"), "pointerdown");
    point(handle("name"), "pointermove", 30);
    dispose();
    point(document, "pointerup", 30);
    await settle();
    expect(writes).toEqual([]);
  });

  it("resizes and commits from the keyboard", async () => {
    const { handle, now, table, width } = setup({ min: 60, max: 215, step: 8 });
    const name = handle("name");
    expect(press(name, "ArrowRight").defaultPrevented).toBe(true);
    await settle();
    expect(table.getState().columnLayout.sizes).toEqual({ name: 208 });
    expect(width("name")).toBe("208px");
    expect(now("name")).toBe("208");
    press(name, "ArrowRight");
    await settle();
    expect(now("name")).toBe("215");
    press(name, "ArrowLeft");
    await settle();
    expect(now("name")).toBe("207");
    press(name, "Home");
    await settle();
    expect(now("name")).toBe("60");
    press(name, "ArrowLeft");
    await settle();
    expect(table.getState().columnLayout.sizes).toEqual({ name: 60 });
  });

  it("adds up presses that come before Solid flushes", async () => {
    const { handle, now } = setup();
    press(handle("name"), "ArrowRight");
    press(handle("name"), "ArrowRight");
    await settle();
    expect(now("name")).toBe("220");
  });

  it("leaves other keys, and keys with a modifier, alone", async () => {
    const { handle, writes } = setup();
    expect(press(handle("name"), "ArrowUp").defaultPrevented).toBe(false);
    expect(press(handle("name"), "ArrowLeft", { altKey: true }).defaultPrevented).toBe(false);
    await settle();
    expect(writes).toEqual([]);
  });

  it("follows the handle's edge in right-to-left text", async () => {
    const { handle, now } = setup();
    handle("name").style.direction = "rtl";
    press(handle("name"), "ArrowLeft");
    await settle();
    expect(now("name")).toBe("210");
    point(handle("name"), "pointerdown");
    point(handle("name"), "pointermove", -30);
    expect(now("name")).toBe("240");
  });

  it("never commits a width setSize would take as a removal", async () => {
    const { handle, table } = setup({ min: 0 });
    press(handle("name"), "Home");
    await settle();
    expect(table.getState().columnLayout.sizes).toEqual({ name: 1 });
  });

  it("follows options given as getters", async () => {
    const table = createRoot(() => createTable(usersTable));
    const { host } = mount(() => {
      const columns = createVisibleColumns(table);
      const resize = createColumnResize(table, {
        get max() {
          return columns().length === 1 ? 300 : 500;
        },
      });
      return <Show when={columns()[0]}>{(column) => <span {...resize.handleProps(column())} />}</Show>;
    });
    expect(get(host, "span", HTMLElement).getAttribute("aria-valuemax")).toBe("500");
    table.columnLayout.setVisible("age", false);
    await settle();
    expect(get(host, "span", HTMLElement).getAttribute("aria-valuemax")).toBe("300");
  });
});
