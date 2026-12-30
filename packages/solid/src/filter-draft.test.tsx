import { createRoot, createSignal, flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { createFilterDraftState, createTable, defineTable, remoteFiltering, type FilterDraftOptions } from "./index.js";
import { counted, get, mount } from "./test/dom.js";

interface User {
  readonly id: string;
  readonly name: string;
}

interface Filters {
  q: string;
  role?: "admin" | "member";
}

const usersTable = defineTable<User>()({
  getRowId: (user) => user.id,
  columns: (col) => [col.key("name")],
  features: [remoteFiltering<Filters>({ initial: { q: "" } })],
});

const setup = (options?: FilterDraftOptions) =>
  createRoot((dispose) => {
    const { table, live } = counted(createTable(usersTable));
    return { dispose, table, live, draft: createFilterDraftState(table, options) };
  });

describe("createFilterDraftState", () => {
  it("follows the draft's edits, then the table after a commit or discard", () => {
    const { dispose, table, draft } = setup();
    expect(draft.value()).toEqual({ q: "" });
    expect(draft.dirty()).toBe(false);
    draft.set("q", "a");
    draft.set("role", "admin");
    flush();
    expect(draft.value()).toEqual({ q: "a", role: "admin" });
    expect(draft.dirty()).toBe(true);
    expect(table.filtering.get()).toEqual({ q: "" });

    draft.commit();
    flush();
    expect(draft.dirty()).toBe(false);
    expect(table.filtering.get()).toEqual({ q: "a", role: "admin" });

    draft.replace({ q: "z" });
    draft.discard();
    flush();
    expect(draft.dirty()).toBe(false);
    expect(draft.value()).toEqual({ q: "a", role: "admin" });
    dispose();
  });

  it("follows outside filter changes while clean, before and after edits", () => {
    const { dispose, table, draft } = setup();
    expect(draft.value()).toEqual({ q: "" });
    table.filtering.set("q", "one");
    flush();
    expect(draft.value()).toEqual({ q: "one" });
    draft.set("q", "two");
    draft.commit();
    table.filtering.set("q", "three");
    flush();
    expect(draft.value()).toEqual({ q: "three" });
    expect(draft.dirty()).toBe(false);
    dispose();
  });

  it("updates `dirty` when the table comes to match the draft", () => {
    const { dispose, table, draft } = setup();
    draft.set("q", "a");
    flush();
    expect(draft.dirty()).toBe(true);
    table.filtering.set("q", "a");
    flush();
    expect(draft.dirty()).toBe(false);
    dispose();
  });

  it.each([
    { options: undefined, shown: { q: "a" } },
    { options: { commit: "all" }, shown: { q: "a" } },
    { options: { commit: "edited" }, shown: { q: "a", role: "admin" } },
  ] as const)("commits what it shows with $options", ({ options, shown }) => {
    const { dispose, table, draft } = setup(options);
    draft.set("q", "a");
    table.filtering.set("role", "admin");
    flush();
    expect(draft.value()).toEqual(shown);
    draft.commit();
    flush();
    expect(table.filtering.get()).toEqual(shown);
    dispose();
  });

  it("follows controlled filters from the table's reactive options", () => {
    const [filters, setFilters] = createSignal<Filters>({ q: "" });
    const { dispose, draft } = createRoot((disposeRoot) => {
      const table = createTable(usersTable, () => ({
        bind: { filtering: { kind: "controlled", state: filters(), onStateChange: (update) => void setFilters(update) } },
      }));
      return { dispose: disposeRoot, draft: createFilterDraftState(table, { commit: "edited" }) };
    });
    flush();
    setFilters({ q: "one" });
    flush();
    expect(draft.value()).toEqual({ q: "one" });
    draft.set("role", "admin");
    setFilters({ q: "two" });
    flush();
    expect(draft.value()).toEqual({ q: "two", role: "admin" });
    draft.commit();
    flush();
    expect(filters()).toEqual({ q: "two", role: "admin" });
    expect(draft.dirty()).toBe(false);
    dispose();
  });

  it("reads the draft at once without an owner", () => {
    const table = createRoot(() => createTable(usersTable));
    const draft = createFilterDraftState(table);
    draft.set("q", "a");
    expect(draft.value()).toEqual({ q: "a" });
    expect(draft.dirty()).toBe(true);
  });

  it("drives a filter form and drops its subscriptions with the component", () => {
    const { table, live } = counted(createRoot(() => createTable(usersTable)));
    const before = live();
    const Form = () => {
      const draft = createFilterDraftState(table);
      return (
        <form>
          <input value={draft.value().q} onInput={(event) => draft.set("q", event.currentTarget.value)} />
          <button type="button" class="apply" disabled={!draft.dirty()} onClick={draft.commit}>
            Apply
          </button>
          <button type="button" class="cancel" onClick={draft.discard}>
            Cancel
          </button>
        </form>
      );
    };
    const { host, dispose } = mount(() => <Form />);
    expect(live()).toBeGreaterThan(before);
    const input = get(host, "input", HTMLInputElement);
    const apply = get(host, ".apply", HTMLButtonElement);
    const type = (text: string) => {
      input.value = text;
      input.dispatchEvent(new InputEvent("input", { bubbles: true }));
      flush();
    };

    table.filtering.set("q", "outside");
    flush();
    expect(input.value).toBe("outside");
    expect(apply.disabled).toBe(true);

    type("ada");
    expect(apply.disabled).toBe(false);
    get(host, ".cancel", HTMLButtonElement).click();
    flush();
    expect(input.value).toBe("outside");
    expect(apply.disabled).toBe(true);

    type("ada");
    apply.click();
    flush();
    expect(table.filtering.get()).toEqual({ q: "ada" });
    expect(apply.disabled).toBe(true);

    dispose();
    expect(live()).toBe(before);
  });
});
