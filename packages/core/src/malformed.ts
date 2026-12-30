import { warnOnce } from "./problem.js";

// A URL, storage or a cast can hand a feature state of any shape, whatever its
// type says. Each built-in `normalize` reads it as unknown fields and treats
// what is malformed as left out. It warns in development and never throws, so
// one bad saved value can't take the table down.

export type Fields = Readonly<Record<string, unknown>>;

export const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);

/** `value` when it has fields, and otherwise no fields, so each one counts as missing. */
export const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {});

/** Warns that `fields` of the `feature` state are malformed. Does nothing for an empty list. */
export const warnMalformed = (feature: string, fields: readonly string[]): void => {
  if (fields.length > 0) warnOnce("state:malformed", [feature, ...fields].join(" "));
};
