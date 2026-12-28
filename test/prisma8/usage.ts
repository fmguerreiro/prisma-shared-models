import assert from 'node:assert/strict'
import type { Shared } from 'prisma-shared-models'
import type { Contract } from './prisma/contract.d.js'
import { db } from './prisma/db.js'

const tables = db.orm.public
type Entry = Shared<Contract, 'DraftEntry' | 'ArchivedEntry'>
type ThreeEntries = Shared<Contract, 'DraftEntry' | 'ArchivedEntry' | 'PublishedEntry'>
type Different = Shared<Contract, 'LeftSide' | 'RightSide'>
type NeedsNote = Shared<Contract, 'ArchivedEntry' | 'ExtraRequired'>
// @ts-expect-error Model names must exist in the public schema.
type Invalid = Shared<Contract, 'DraftEntry' | 'MissingEntry'>

const differentTables: Different[] = [tables.LeftSide, tables.RightSide]
const noteTables: NeedsNote[] = [tables.ArchivedEntry, tables.ExtraRequired]

const data = { tenantId: 'team', slug: 'one', title: 'hello' }

async function exercise(m: ThreeEntries, expectedDefault: boolean) {
  const created = await m.create(data)
  assert.equal(created.active, expectedDefault)
  const rows = await m.where({ tenantId: 'team' }).all()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].title, 'hello')
  const ids = await m.where({ tenantId: 'team' }).select('id').all()
  assert.deepEqual(ids, [{ id: created.id }])
  assert.equal(await m.where({ id: created.id }).updateAndCount({ active: false }), 1)
  const updated = await m.upsert({ create: data, update: { title: 'edited' }, conflictOn: ['tenantId', 'slug'] })
  assert.equal(updated.id, created.id)
  assert.equal(updated.active, false)
  assert.equal(updated.title, 'edited')
  const inserted = await m.upsert({ create: { ...data, slug: 'two' }, update: { title: 'unexpected' }, conflictOn: ['tenantId', 'slug'] })
  assert.equal(inserted.title, 'hello')
  assert.equal(inserted.active, expectedDefault)
  assert.equal(await m.where({ tenantId: 'team' }).deleteAndCount(), 2)
  assert.deepEqual(await m.where({ tenantId: 'team' }).all(), [])
}

await tables.EntryLookalike.create(data)
await exercise(tables.DraftEntry, true)
await exercise(tables.ArchivedEntry, false)
await exercise(tables.PublishedEntry, true)
const lookalikes = await tables.EntryLookalike.where({ tenantId: 'team' }).all()
assert.equal(lookalikes.length, 1)
assert.equal(lookalikes[0].title, 'hello')
await tables.EntryLookalike.where({ tenantId: 'team' }).deleteAndCount()
console.log('shared collections passed; lookalike unchanged')

async function reject(m: Entry, three: ThreeEntries) {
  const [different] = differentTables
  const [needsNote] = noteTables
  // @ts-expect-error A structurally similar table is not a member.
  const wrong: Entry = tables.EntryLookalike
  // @ts-expect-error A group member cannot stand in for a different group.
  const wrongGroup: Entry = tables.PublishedEntry
  // @ts-expect-error Mutations require a filter.
  await m.deleteAndCount()
  // @ts-expect-error Mutations require a filter.
  await m.updateAndCount({ active: false })
  // @ts-expect-error Empty shorthand filters are not allowed.
  m.where({})
  // @ts-expect-error undefined alone cannot filter a mutation.
  m.where({ id: undefined })
  const nested = { ...data, owner: { connect: { id: 1 } } }
  // @ts-expect-error Nested writes are not shared, even via a variable.
  await m.create(nested)
  // @ts-expect-error A member-only field is not shared.
  await m.where({ draftNote: 'no' }).all()
  // @ts-expect-error A member-only field is not shared.
  await m.create({ ...data, draftNote: 'no' })
  // @ts-expect-error A member-only field is not shared.
  await m.where({ id: 1 }).updateAndCount({ draftNote: 'no' })
  // @ts-expect-error title is not a unique key.
  await m.upsert({ create: data, update: { title: 'x' }, conflictOn: ['title'] })
  // @ts-expect-error reference is unique on only one member.
  await m.upsert({ create: data, update: { title: 'x' }, conflictOn: ['reference'] })
  // @ts-expect-error Duplicated columns do not form the shared unique key.
  await m.upsert({ create: data, update: { title: 'x' }, conflictOn: ['tenantId', 'tenantId'] })
  // @ts-expect-error Required common fields are missing.
  await m.create({ tenantId: 'team', slug: 'one' })
  const rows = await m.where({ id: 1 }).all()
  // @ts-expect-error Member-only fields are not in the result.
  rows[0].draftNote
  // @ts-expect-error Relations are not in the result even when present on both models.
  rows[0].owner
  // @ts-expect-error Relations cannot be used in shorthand filters.
  m.where({ owner: null })
  // @ts-expect-error Relations cannot be selected.
  m.where({ id: 1 }).select('owner')
  // @ts-expect-error Member-only fields cannot be selected.
  m.where({ id: 1 }).select('draftNote')
  const ids = await m.where({ id: 1 }).select('id').all()
  // @ts-expect-error An id-only projection has no title.
  ids[0].title
  const typo = { tenantId: 'team', slgu: 'one' }
  // @ts-expect-error No member has this misspelled field.
  await m.where(typo).deleteAndCount()
  const extra = { ...data, draftNote: 'no' }
  // @ts-expect-error Variables cannot smuggle in member-only fields.
  await m.create(extra)
  // @ts-expect-error Variables cannot smuggle in member-only fields.
  await m.where(extra).deleteAndCount()
  // @ts-expect-error Variables cannot smuggle in member-only fields.
  await m.where({ id: 1 }).updateAndCount(extra)
  // @ts-expect-error The update branch cannot write a member-only field.
  await m.upsert({ create: data, update: extra, conflictOn: ['id'] })
  // @ts-expect-error The create branch cannot write a member-only field.
  await m.upsert({ create: extra, update: data, conflictOn: ['id'] })
  await m.where({ reference: 'ref' }).all()
  // @ts-expect-error The third member lacks a field shared by the first two.
  await three.where({ reference: 'ref' }).all()

  const row = (await different.where({ id: 1 }).all())[0]
  // @ts-expect-error Different scalar types are not shared.
  row.variant
  // @ts-expect-error Different nullability is not shared.
  row.alias
  // @ts-expect-error List and scalar types are not shared.
  row.tags
  // @ts-expect-error Different scalar types are not shared.
  await different.where({ variant: 'str' }).deleteAndCount()
  // @ts-expect-error Different scalar types are not shared.
  await different.where({ id: 1 }).updateAndCount({ variant: 'str' })
  // @ts-expect-error Different nullability is not shared.
  await different.where({ id: 1 }).updateAndCount({ alias: null })
  // @ts-expect-error List and scalar types are not shared.
  await different.where({ id: 1 }).updateAndCount({ tags: 'str' })
  // @ts-expect-error A required member-only field makes shared creation impossible.
  await needsNote.create({ title: 'x' })
  // @ts-expect-error The create branch has the same requirement.
  await needsNote.upsert({ create: { title: 'x' }, update: { title: 'x' }, conflictOn: ['id'] })
}
