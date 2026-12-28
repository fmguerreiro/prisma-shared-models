# Prisma shared models

Write one TypeScript function for several Prisma models. Name the models a helper may use, then call their shared operations without casts or hand-written method signatures.

This is for projects with parallel models, such as draft and archived entries. It does not connect to a database or add code to your application's runtime.

## Get started

Use Node.js 22.18 or later and TypeScript 5.9 in strict mode.

```sh
npm install --save-dev 'git+https://github.com/fmguerreiro/prisma-shared-models.git#v0.3.0'
```

## Prisma 8 with PostgreSQL

In a project using `@prisma/orm-postgres` 8.0.1, run `npx prisma contract emit` after schema changes. Import `Shared` as a type. You don't need a config file or a second generator.

```ts
import type { Shared } from 'prisma-shared-models'
import type { Contract } from './prisma/contract.d.js'
import { db } from './prisma/db.js'

type Entry = Shared<Contract, 'DraftEntry' | 'ArchivedEntry'>

function deleteEntries(entries: Entry, tenantId: string) {
  return entries.where({ tenantId }).deleteAndCount()
}

await deleteEntries(db.orm.public.DraftEntry, 'team')
```

`Shared` uses model and field names from the `public` namespace, including names mapped with `@@map` and `@map`. TypeScript rejects unlisted collections even if their fields match.

- Call `where` with at least one defined shared field before `all`, `select(field).all`, `updateAndCount`, or `deleteAndCount`.
- `create` and `upsert` need all required inputs from every model. If a required field isn't shared, neither call is available. For `conflictOn`, use a shared primary key or unique constraint in declaration order.
- Only fields with matching types, nullability and list status are shared. Relations and nested writes are excluded. See the [schema](test/prisma8/contract.prisma) and [queries](test/prisma8/usage.ts).

## Prisma 6 and 7

Use matching versions of `prisma` and `@prisma/client`. Run `npx prisma generate` first.

In a project with `DraftEntry` and `ArchivedEntry` models, save this as `shared-models.json`. Use the model names from your Prisma schema, not the database table names.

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

**Prisma 6:** The config above uses `prisma-client-js` with its default `@prisma/client` output.

**Prisma 7:** Run `npm install --save-dev --save-exact @prisma/get-dmmf@7.10.1`. Add these fields alongside `output` in the config:

```json
{
  "schema": "./prisma/schema.prisma",
  "client": "./generated/prisma/client.js"
}
```

`schema` points to a single Prisma schema file relative to the config. `client` is the import path from the generated types to your Prisma client. Use that path for the `Prisma` import below too, adjusting it for the file's location. If you use `prisma-client-js` with its default output, omit `client`.

```sh
npx prisma-shared-models shared-models.json
```

The command writes `shared-models.generated.ts` next to the config. Use `EntryTable` where you choose the delegate and `EntryModel` where you use it:

```ts
import type { Prisma } from "@prisma/client";
import type { EntryModel, EntryTable } from "./shared-models.generated.js";

function chooseTable(tx: Prisma.TransactionClient, archived: boolean): EntryTable {
  return archived ? tx.archivedEntry : tx.draftEntry;
}

function deleteEntries(model: EntryModel, ids: number[]) {
  return model.deleteMany({ where: { id: { in: ids } } });
}

function removeEntries(tx: Prisma.TransactionClient, ids: number[]) {
  return deleteEntries(chooseTable(tx, true), ids);
}
```

TypeScript rejects an unlisted delegate returned by `chooseTable`. Keep that annotation at the selection boundary: `EntryModel` is a structural type for calling methods, not a replacement for the allowlist.

Regenerate the Prisma client and these types after changing the schema. If you commit the output, run `npx prisma-shared-models --check shared-models.json` in CI after `prisma generate`. It exits with an error for missing or stale output and doesn't rewrite the file.

### What the generator shares

- `findMany`, `create`, `updateMany`, `upsert`, and `deleteMany` are opt-in per group.
- A column must have the same name, type, nullability, and list status on every model. Relations and composites are excluded. Generation fails if `create` or `upsert` needs a required field the group won't expose.
- `updateMany` and `deleteMany` require a `where` object, not an effective filter. With Prisma's default settings, both `{}` and `{ id: undefined }` can leave a query unfiltered.
- `upsert` accepts only unique keys common to every model, including compound keys with matching Prisma names and fields.
- `findMany` fetches whole rows by default; the return type exposes only the shared columns. To fetch fewer columns, set `"select": ["id"]` in the group and call `model.findMany({ where: {}, select: { id: true } })`. Each group has one fixed selection, not a generic `select` or `include`.

### Run the generator example

```sh
npm ci
npm test
```

The tests use the [example schema](example/schema.prisma) and [config](example/shared-models.json) to generate types, check them with TypeScript, and run shared operations on a temporary SQLite database.

[MIT License](LICENSE)
