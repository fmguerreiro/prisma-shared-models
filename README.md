# Prisma shared models

Write one type-safe query for multiple Prisma models without casts.

## Prisma 8 with PostgreSQL

**Before:** Drafts and archived entries both have `tenantId`. The query works on either model alone, but TypeScript rejects it on the union.

```ts
import { db } from './prisma/db.js'

const tables = db.orm.public
type Entry = typeof tables.DraftEntry | typeof tables.ArchivedEntry

function listEntries(entries: Entry, tenantId: string) {
  return entries.where({ tenantId }).all()
  // TS2353: 'tenantId' does not exist in type 'WhereArg'.
}
```

**After:** `Shared` gives the same function a type that exposes only the fields both models share.

```ts
import type { Shared } from 'prisma-shared-models'
import type { Contract } from './prisma/contract.d.js'
import { db } from './prisma/db.js'

type Entry = Shared<Contract, 'DraftEntry' | 'ArchivedEntry'>

function listEntries(entries: Entry, tenantId: string) {
  return entries.where({ tenantId }).all()
}

const tables = db.orm.public
await listEntries(tables.DraftEntry, 'team')
await listEntries(tables.ArchivedEntry, 'team')
// await listEntries(tables.PublishedEntry, 'team')  // Type error
```

TypeScript still rejects `draftNote` in the filter because only drafts have it.

## Get started

Across all supported Prisma versions, shared fields must match in name, type, nullability and list status. Relations and nested writes are excluded.

Use Node.js 22.18+ and TypeScript 5.9 in strict mode.

```sh
npm install -D 'git+https://github.com/fmguerreiro/prisma-shared-models.git#v0.3.0'
```

**Prisma 8:** With `@prisma/orm-postgres` 8.0.1, run `npx prisma contract emit` after schema changes. `Shared` uses the `public` model and field names from your [schema](test/prisma8/contract.prisma). No extra generator or runtime code.

Pass at least one defined field to `where` before reading, updating or deleting. `create` and `upsert` need all required fields from both models. For `conflictOn`, list a shared key’s fields in declaration order. See [example queries](test/prisma8/usage.ts).

## Prisma 6 and 7

Use matching `prisma` and `@prisma/client` versions. Save this as `shared-models.json`:

```json
{
  "output": "./shared-models.generated.ts",
  "groups": {
    "Entry": {
      "models": ["DraftEntry", "ArchivedEntry"],
      "operations": ["findMany", "deleteMany"]
    }
  }
}
```

**Prisma 6** assumes the default `@prisma/client` output. **Prisma 7** also needs `npm install -D -E @prisma/get-dmmf@7.10.1`. Add `"schema": "./prisma/schema.prisma"` beside `output` and, for custom output, `"client": "./generated/prisma/client.js"`. The schema path is relative to the config. The client import is relative to the generated types.

```sh
npx prisma generate
npx prisma-shared-models shared-models.json
```

`EntryTable` restricts which models callers can pass. `EntryModel` exposes the shared operations but doesn't enforce membership on its own.

```ts
import type { EntryModel, EntryTable } from './shared-models.generated.js'

function listEntries(table: EntryTable, tenantId: string) {
  const entries: EntryModel = table
  return entries.findMany({ where: { tenantId } })
}
```

Rerun both commands after schema changes. To check committed output in CI, run `npx prisma-shared-models --check shared-models.json` after `prisma generate`.

### What the generator shares

- `findMany` fetches whole rows but exposes only shared fields. Set a fixed `select` in the [config](example/shared-models.json) to [fetch fewer columns](example/usage.ts).
- `create` and `upsert` require all mandatory inputs to be shared. `upsert` accepts only shared unique keys, including compound keys with matching names and fields.
- `updateMany` and `deleteMany` require `where`, but `{}` or `{ id: undefined }` can still affect every row.

### Run the generator example

Run `npm ci` and `npm test` in this repo to try the [example schema](example/schema.prisma) on SQLite.

[MIT License](LICENSE)
