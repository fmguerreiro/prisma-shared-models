import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PrismaClient } from '@prisma/client';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = path.join(root, 'src/cli.mjs');
const exampleConfig = path.join(root, 'example/shared-models.json');
const schema = path.join(root, 'example/schema.prisma');

function run(args, options = {}) {
  return spawnSync(process.execPath, args, {
    cwd: root,
    encoding: 'utf8',
    ...options,
  });
}

function succeeds(result) {
  assert.equal(result.status, 0, `${result.error ?? ''}\n${result.stdout}\n${result.stderr}`);
}

test('generation is deterministic, check is read-only, and the examples type-check and run', async (t) => {
  const configDir = await mkdtemp(path.join(root, 'example/.integration-'));
  t.after(() => rm(configDir, { recursive: true, force: true }));
  const configPath = path.join(configDir, 'shared-models.json');
  const usagePath = path.join(configDir, 'usage.ts');
  await copyFile(exampleConfig, configPath);
  await copyFile(path.join(root, 'example/usage.ts'), usagePath);
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  const generated = path.resolve(configDir, config.output);

  const missing = run([cli, '--check', configPath]);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /is missing or stale\. Run prisma-shared-models/);
  await assert.rejects(readFile(generated), { code: 'ENOENT' });

  succeeds(run([cli, configPath]));
  const first = await readFile(generated);
  succeeds(run([cli, configPath]));
  assert.deepEqual(await readFile(generated), first);
  succeeds(run([cli, '--check', configPath]));

  const stale = Buffer.concat([first, Buffer.from('\n// stale\n')]);
  await writeFile(generated, stale);
  const check = run([cli, '--check', configPath]);
  assert.equal(check.status, 1);
  assert.match(check.stderr, /is missing or stale\. Run prisma-shared-models/);
  assert.deepEqual(await readFile(generated), stale, '--check must not rewrite stale output');
  succeeds(run([cli, configPath]));
  assert.deepEqual(await readFile(generated), first);
  succeeds(run([cli, '--check', configPath]));

  const project = path.join(configDir, 'tsconfig.json');
  await writeFile(project, JSON.stringify({ extends: '../../tsconfig.json', include: ['usage.ts'] }));
  succeeds(run([path.join(root, 'node_modules/typescript/bin/tsc'), '--project', project]));
  const { chooseTable, readEntryIds } = await import(pathToFileURL(usagePath));

  const url = `file:${path.join(configDir, 'smoke.db')}`;
  succeeds(run([
    path.join(root, 'node_modules/prisma/build/index.js'),
    'db', 'push', '--schema', schema, '--skip-generate',
  ], { env: { ...process.env, DATABASE_URL: url } }));

  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    for (const archived of [false, true]) {
      const table = chooseTable(prisma, archived);
      const data = { tenantId: 'team', slug: 'one', title: 'Original' };
      const created = await table.create({ data });
      assert.equal(created.title, 'Original');
      assert.deepEqual(await readEntryIds(table), [{ id: created.id }]);
      assert.equal((await table.findMany({ where: { id: created.id } }))[0].title, 'Original');
      assert.equal((await table.updateMany({ where: { id: created.id }, data: { title: 'Updated' } })).count, 1);
      const updated = await table.upsert({
        where: { entryIdentity: { tenantId: 'team', slug: 'one' } },
        create: data,
        update: { title: 'Upserted' },
      });
      assert.equal(updated.title, 'Upserted');
      const inserted = await table.upsert({
        where: { entryIdentity: { tenantId: 'team', slug: 'two' } },
        create: { ...data, slug: 'two' },
        update: { title: 'Unexpected' },
      });
      assert.equal(inserted.title, 'Original');
      assert.equal((await table.deleteMany({ where: { tenantId: 'team' } })).count, 2);
      assert.deepEqual(await table.findMany({ where: { tenantId: 'team' } }), []);
    }
  } finally {
    await prisma.$disconnect();
  }
});
