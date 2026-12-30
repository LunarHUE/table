import { describe, expect, it } from "vitest";
import { columnVisible, isSelected, sortDir } from "./index.js";

describe("deprecated selectors", () => {
  it("still read a feature's whole state", () => {
    expect(sortDir("age")([{ id: "age", desc: true }])).toBe("desc");
    expect(columnVisible("age")({ hidden: ["age"] })).toBe(false);
    expect(isSelected("u1")({ mode: "all", except: ["u2"] })).toBe(true);
  });
});
