import type { AnyFeature, FeatureStateSeam, InitialState } from "./feature.js";

// Where each feature's state starts, and how a partial value fills in from
// it. The store and `resolveTableState` share these, so both read a table's
// `initialState` the same way.

type Values = Readonly<Record<string, unknown>>;

const isPlainObject = (value: unknown): value is Values => {
  if (typeof value !== "object" || value === null) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  // Parsers such as `querystring.parse` return null-prototype objects, and those need the defaults too.
  return proto === null || proto === Object.prototype;
};

/**
 * Merges a partial plain-object override onto its default, leaving arrays and discriminated unions intact.
 * An `undefined` value keeps the default, or drops the key when `undefinedRemoves` is set.
 */
export const mergeFeature = (base: unknown, override: unknown, undefinedRemoves: boolean): unknown => {
  if (override === undefined) return base;
  if (!isPlainObject(base) || !isPlainObject(override)) return override;
  if ("mode" in base && "mode" in override && base.mode !== override.mode) return override;
  const merged: Record<string, unknown> = { ...base };
  for (const key of Object.keys(override)) {
    // JSON.parse can produce an own "__proto__" key, and assigning it would replace the merged object's prototype.
    if (key === "__proto__") continue;
    const val = override[key];
    if (val === undefined && undefinedRemoves) Reflect.deleteProperty(merged, key);
    else if (val !== undefined || !(key in base)) merged[key] = val;
  }
  return merged;
};

/**
 * A feature's state before `normalize`: `given`, the table's `initialState`
 * for it, or else the feature's own `initial`. A `columnLayout` may leave
 * fields out, and those start from `initial`.
 */
export const startingState = (feature: AnyFeature, seam: FeatureStateSeam<unknown, unknown>, given: unknown): unknown => {
  const partial = feature.name === "columnLayout";
  if (given !== undefined && !partial) return given;
  // A state that is itself a function must come from the function form, so a function is always the maker.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const initial = typeof seam.initial === "function" ? (seam.initial as InitialState<unknown, unknown>)(feature.options) : seam.initial;
  // A whole layout stays the object given, so its slice keeps the app's reference.
  if (isPlainObject(initial) && isPlainObject(given) && Object.keys(initial).every((key) => given[key] !== undefined)) return given;
  return mergeFeature(initial, given, false);
};
