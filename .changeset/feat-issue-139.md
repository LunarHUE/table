---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

`table.transaction(fn, options?)` runs several commands and gives each owner of bound state one write for all of them, so setting a cursor and a page makes one history entry. Options such as `{ replace: true }` arrive as the second argument of `onWrite`, `set` or `onStateChange`. `table.batch` works as before. A custom feature with an `api` can no longer be named `transaction`.
