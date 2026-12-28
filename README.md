# Prisma shared models

Write one type-safe query for several Prisma models.

Drafts and archived posts both have a `tenantId`. Combine their Prisma types with `|` and TypeScript can reject a filter on `tenantId`.

`prisma-shared-models` gives you a type for the fields and methods both models support. In the shared query, `entries` can be either `drafts` or `archives`.

| Prisma | Before: one query per model | After: one query for either model |
| --- | --- | --- |
| 6 and 7 | `drafts.findMany({ where: { tenantId } })`<br>`archives.findMany({ where: { tenantId } })` | `entries.findMany({ where: { tenantId } })` |
| 8 | `drafts.where({ tenantId }).all()`<br>`archives.where({ tenantId }).all()` | `entries.where({ tenantId }).all()` |

TypeScript won’t let you pass `PublishedEntry` to the shared function or filter by `draftNote`, a field only drafts have.

## Install

Use Node.js 22.18+ and TypeScript 5.9 in strict mode.

```sh
npm install -D 'git+https://github.com/fmguerreiro/prisma-shared-models.git#v0.3.0'
```

Shared fields must match in name, type, nullability and list status. Relations and nested writes are excluded.

Choose your version: [Prisma 8 with PostgreSQL](#prisma-8-with-postgresql) or [Prisma 6 and 7](#prisma-6-and-7).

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
