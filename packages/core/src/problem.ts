// Core has no node or DOM types, so these declare the globals the development checks use.
declare const process: { readonly env: { readonly NODE_ENV?: string } };
declare const console: { warn(message: string): void };

/**
 * The errors page, up to the anchor. Each code's entry has the anchor
 * `core:<code>`. Only development messages carry the link, so production
 * builds don't pay for it in every message.
 */
const docs = "https://table.lunarhue.dev/errors#core:";

/** Every error and warning code, as the errors page lists it. Core raises all of them but `column:unknown`, which nothing raises today. */
export type Code =
  | "feature:duplicate"
  | "feature:reserved"
  | "feature:cycle"
  | "feature:missing"
  | "feature:unknown"
  | "feature:unkeyed"
  | "feature:uncalled"
  | "column:duplicate"
  | "column:unknown"
  | "row:duplicate-id"
  | "store:copies"
  | "store:uncounted"
  | "bind:owner"
  | "state:malformed";

/**
 * The message for `code`: the package, then what went wrong. Development
 * says it in a sentence, built from `value`, and links to the code's entry on
 * the errors page. A bundler replaces the read of NODE_ENV with "production",
 * folds the check to false and drops the sentences and the link, so
 * production says the code, with `value` after it when there is one.
 */
export function problem(code: Code, value = ""): string {
  let text = value ? `${code} ${value}` : code;
  if (typeof process !== "undefined" && process.env.NODE_ENV !== "production") {
    const sentences: Record<Code, (value: string) => string> = {
      "feature:duplicate": (name) => `Two features are named "${name}".`,
      "feature:reserved": (name) => `A feature with an API can't be named "${name}", since the table has a member with that name. Rename it.`,
      "feature:cycle": (name) => `Feature "${name}" is part of a \`requires\` cycle.`,
      "feature:missing": (names) => {
        const [name, by] = names.split(" ");
        return `Add ${name}() to this table's features: ${by ? `feature "${by}" requires it` : "the table uses it"}.`;
      },
      "feature:unknown": (name) => `No feature is named "${name}".`,
      "feature:unkeyed": (name) => `Feature "${name}" has no per-row or per-column state.`,
      "feature:uncalled": (name) =>
        `Expected a feature instance, received a function (did you forget to call ${name ? `${name}()` : "it"}?).`,
      "column:duplicate": (id) => `Two columns have the id "${id}". Give each column its own id.`,
      "column:unknown": (id) => `No column has the id "${id}".`,
      "row:duplicate-id": (id) => `Two rows have the id "${id}". Return a unique id from \`getRowId\`.`,
      "store:copies": () => "This table's features come from two copies of @lunarhue/table-core. Install one copy.",
      "store:uncounted": () =>
        "This table's subscriptions aren't counted. Pass the table `createTableStore` returned, not a copy, and make it with NODE_ENV set to something other than production.",
      "bind:owner": (name) =>
        `Slice "${name}" changed owner after the table was made. Keep each slice bound to one owner for the table's life.`,
      "state:malformed": (names) => {
        const [name, ...fields] = names.split(" ");
        // A list or an app's own filters have no field to name when the whole state is wrong.
        if (fields.length === 0) return `The "${name}" state has the wrong type, so the table ignores it.`;
        return `The "${name}" state has missing or wrong-typed fields, which count as empty: ${fields.join(", ")}.`;
      },
    };
    text = `${sentences[code](value)} ${docs}${code}`;
  }
  return `@lunarhue/table-core: ${text}`;
}

const warned = new Set<string>();

/** Logs the message for `code` and `value` the first time they come up. Production logs nothing. */
export function warnOnce(code: Code, value: string): void {
  if (typeof process === "undefined" || process.env.NODE_ENV === "production") return;
  const message = problem(code, value);
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(message);
}
