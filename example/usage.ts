import type { Prisma } from '@prisma/client';
import type { EntryIdModel, EntryIdTable, EntryModel, EntryTable } from './shared-models.generated.js';

export function chooseTable(tx: Prisma.TransactionClient, archived: boolean): EntryTable {
  return archived ? tx.archivedEntry : tx.draftEntry;
}

export function readEntryIds(model: EntryIdModel) {
  return model.findMany({ where: { tenantId: 'team' }, select: { id: true } });
}

async function checkTypeBoundaries(tx: Prisma.TransactionClient, table: EntryTable, idTable: EntryIdTable) {
  const model: EntryModel = table;
  const ids: EntryIdModel = idTable;
  const rows = await model.findMany({ where: { tenantId: 'team' } });
  rows[0]?.title;
  // @ts-expect-error only fields shared with ArchivedEntry appear in the result
  rows[0]?.draftNote;

  await model.create({ data: { tenantId: 'team', slug: 'one', title: 'Draft' } });
  await model.updateMany({ where: { tenantId: 'team' }, data: { active: false } });
  await model.upsert({
    where: { entryIdentity: { tenantId: 'team', slug: 'one' } },
    create: { tenantId: 'team', slug: 'one', title: 'Draft' },
    update: { title: 'Revised' },
  });
  await model.deleteMany({ where: { tenantId: 'team' } });

  const projection = { where: {}, select: { id: true } };
  // @ts-expect-error a projection would omit columns from the promised row
  await model.findMany(projection);
  const data = { tenantId: 'team', slug: 'one', title: 'Draft' };
  const createWithoutTitle = { data, omit: { title: true } };
  // @ts-expect-error create promises a row with title
  await model.create(createWithoutTitle);
  const upsertWithoutTitle = {
    where: { entryIdentity: { tenantId: 'team', slug: 'one' } },
    create: data,
    update: data,
    select: { id: true },
  };
  // @ts-expect-error upsert promises a row with title
  await model.upsert(upsertWithoutTitle);
  // @ts-expect-error updateMany must include a filter
  await model.updateMany({ data: { title: 'No filter' } });
  // @ts-expect-error deleteMany must include a filter
  await model.deleteMany({});
  // @ts-expect-error only common fields may be used in a filter
  await model.findMany({ where: { draftNote: 'Only on drafts' } });
  // @ts-expect-error only common fields may be created
  await model.create({ data: { tenantId: 'team', slug: 'one', title: 'Draft', draftNote: 'Only on drafts' } });

  const selected = await readEntryIds(ids);
  selected[0]?.id;
  // @ts-expect-error the fixed selection does not return title
  selected[0]?.title;
  // @ts-expect-error the fixed selection is required
  await ids.findMany({ where: {} });
  const extraSelection = { where: {}, select: { id: true, draftNote: true } } satisfies Prisma.DraftEntryFindManyArgs;
  // @ts-expect-error draftNote is not available on ArchivedEntry
  await ids.findMany(extraSelection);

  // @ts-expect-error the lookalike is not listed in the Entry group
  const notEntry: EntryTable = tx.entryLookalike;
  // @ts-expect-error the lookalike is not listed in the EntryId group
  const notEntryId: EntryIdTable = tx.entryLookalike;
}
