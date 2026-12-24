# @lunarhue/table-core

## 0.1.1

### Patch Changes

- [#101](https://github.com/LunarHUE/table/pull/101) [`6389656`](https://github.com/LunarHUE/table/commit/638965607b8f6d1d4d43c5dc647e2bab12acf3ea) Thanks [@tristendillon](https://github.com/tristendillon)! - Correct the `Column` and `ColumnOptions` docs, which said adapters type the `cell`, `header` and `footer` slots. The slots are `unknown`, so TypeScript doesn't check the components you assign to them.

- [#101](https://github.com/LunarHUE/table/pull/101) [`6389656`](https://github.com/LunarHUE/table/commit/638965607b8f6d1d4d43c5dc647e2bab12acf3ea) Thanks [@tristendillon](https://github.com/tristendillon)! - Add `defineRenderers(columns)` to React and Solid. Assign typed cell, header and footer components by column ID and reuse the same columns across views.
