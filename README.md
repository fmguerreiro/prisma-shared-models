# Prisma shared models

`prisma-shared-models` creates a **shared, type-safe interface for multiple Prisma models** so you can write one function that works with any of them.

Drafts and archived posts both have a `tenantId`, but combining their Prisma types with `|` can make TypeScript reject that filter. With `Shared`, one function can query either table. Here’s the change in Prisma 8:

```diff
- function listDrafts(tenantId: string) {
-   return db.orm.public.DraftEntry.where({ tenantId }).all()
- }
-
- function listArchivedPosts(tenantId: string) {
-   return db.orm.public.ArchivedEntry.where({ tenantId }).all()
- }
+ type Entry = Shared<Contract, 'DraftEntry' | 'ArchivedEntry'>
+
+ function listEntries(entries: Entry, tenantId: string) {
+   return entries.where({ tenantId }).all()
+ }
```

TypeScript accepts either model but rejects `PublishedEntry`. It also rejects filtering by `draftNote` because only drafts have that field.

## Install

Use Node.js 22.18+ and TypeScript 5.9 in strict mode.

```sh
npm install -D 'git+https://github.com/fmguerreiro/prisma-shared-models.git#v0.3.0'
```

Shared fields must match in name, type, nullability and list status. Relations and nested writes are excluded.

| Prisma version | How you get the shared interface |
| --- | --- |
| [8 with PostgreSQL](#prisma-8-with-postgresql) | Pass model names to `Shared` using your Prisma contract. |
| [6 and 7](#prisma-6-and-7) | Generate TypeScript types from a list of models and operations. |

## Prisma 8 with PostgreSQL

With `@prisma/orm-postgres` 8.0.1, run `npx prisma contract emit` now and after schema changes. Pass model names from `public` to `Shared`. No extra generator is needed.

```ts
import type { Shared } from 'prisma-shared-models'
import type { Contract } from './prisma/contract.d.js'
import { db } from './prisma/db.js'

type Entry = Shared<Contract, 'DraftEntry' | 'ArchivedEntry'>

function listEntries(entries: Entry, tenantId: string) {
  return entries.where({ tenantId }).all()
}

await listEntries(db.orm.public.DraftEntry, 'team')
await listEntries(db.orm.public.ArchivedEntry, 'team')
```

Pass at least one defined field to `where` before reading, updating or deleting. `create` and `upsert` need all required fields from both models. For `conflictOn`, list a shared key’s fields in declaration order.

[Example schema](test/prisma8/contract.prisma) · [Example queries](test/prisma8/usage.ts)

## Prisma 6 and 7

Use matching `prisma` and `@prisma/client` versions. Create `shared-models.json`:

- **Prisma 6:** Use the config below for the default `@prisma/client` output.
- **Prisma 7:** Run `npm install -D -E @prisma/get-dmmf@7.10.1`. Include `"schema": "./prisma/schema.prisma"` beside `output` and, for custom output, `"client": "./generated/prisma/client.js"`. The schema path is relative to the config. The client import is relative to the generated types.

```json
{
  "output": "./shared-models.generated.ts",
  "groups": {
    "Entry": {
      "models": ["DraftEntry", "ArchivedEntry"],
      "operations": ["findMany"]
    }
  }
}
```

Generate the client and shared types. Rerun both commands after schema changes.

```sh
npx prisma generate
npx prisma-shared-models shared-models.json
```

With your existing `prisma` client, use `EntryTable` to restrict callers to the listed models and `EntryModel` to call their shared methods.

```ts
import type { EntryModel, EntryTable } from './shared-models.generated.js'

function listEntries(table: EntryTable, tenantId: string) {
  const entries: EntryModel = table
  return entries.findMany({ where: { tenantId } })
}

await listEntries(prisma.draftEntry, 'team')
await listEntries(prisma.archivedEntry, 'team')
```

### Other operations and checks

- `findMany` fetches whole rows but exposes only shared fields. Set a fixed `select` in the [config](example/shared-models.json) to [fetch fewer columns](example/usage.ts).
- `create` and `upsert` require all mandatory inputs to be shared. `upsert` accepts only shared unique keys, including compound keys with matching names and fields.
- `updateMany` and `deleteMany` require `where`, but `{}` or `{ id: undefined }` can still affect every row.

To check committed output, run `npx prisma-shared-models --check shared-models.json` after `prisma generate`. To try the [SQLite example](example/schema.prisma) in this repo, run `npm ci` and `npm test`.

[MIT License](LICENSE)
