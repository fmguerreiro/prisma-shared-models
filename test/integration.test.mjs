import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import prismaPackage from 'prisma/package.json' with { type: 'json' };

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = path.join(root, 'src/cli.mjs');
const exampleConfig = path.join(root, 'example/shared-models.json');
const exampleSchema = path.join(root, 'example/schema.prisma');
const prismaCli = path.join(root, 'node_modules/prisma/build/index.js');
const prisma7 = prismaPackage.version.startsWith('7.');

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

async function prepareExample(dir) {
  const config = JSON.parse(await readFile(exampleConfig, 'utf8'));
  const configPath = path.join(dir, 'shared-models.json');
  const usage = await readFile(path.join(root, 'example/usage.ts'), 'utf8');
  let args = ['--schema', exampleSchema];
  if (prisma7) {
    config.schema = './schema.prisma';
    config.client = './generated/client.js';
    const schema = path.join(dir, config.schema);
    const source = await readFile(exampleSchema, 'utf8');
    await writeFile(schema, source
      .replace('provider = "prisma-client-js"', 'provider = "prisma-client"\n  output   = "./generated"')
      .replace(/^\s*url\s*=.*$/m, ''));
    const prismaConfig = path.join(dir, 'prisma.config.ts');
    await writeFile(prismaConfig, 'export default { datasource: { url: process.env.DATABASE_URL } };\n');
    args = ['--schema', schema, '--config', prismaConfig];
  }
  await writeFile(configPath, JSON.stringify(config));
  await writeFile(path.join(dir, 'usage.ts'), usage.replace('@prisma/client', config.client ?? '@prisma/client'));
  return { args, configPath, generated: path.resolve(dir, config.output) };
}

async function connect(built, url) {
  if (prisma7) {
    const { PrismaClient } = await import(pathToFileURL(path.join(built, 'generated/client.js')));
    const { PrismaBetterSqlite3 } = await import('@prisma/adapter-better-sqlite3');
    return new PrismaClient({ adapter: new PrismaBetterSqlite3({ url }) });
  }
  const { PrismaClient } = await import('@prisma/client');
  return new PrismaClient({ datasources: { db: { url } } });
}

test('generation is deterministic, check is read-only, and the examples type-check and run', async (t) => {
  const configDir = await mkdtemp(path.join(root, 'example/.integration-'));
  t.after(() => rm(configDir, { recursive: true, force: true }));
  const { args, configPath, generated } = await prepareExample(configDir);
  const url = `file:${path.join(configDir, 'smoke.db')}`;
  const env = { ...process.env, DATABASE_URL: url };
  succeeds(run([prismaCli, 'generate', ...args], { env }));

  const missing = run([cli, '--check', configPath]);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /is missing or stale\. Run prisma-shared-models/);
  await assert.rejects(readFile(generated), { code: 'ENOENT' });

  succeeds(run([cli, configPath]));
  const first = await readFile(generated);
  const incomplete = path.join(configDir, 'missing-schema.json');
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  await writeFile(incomplete, JSON.stringify({ ...config, client: './other/client.js', schema: undefined }));
  const mismatch = run([cli, incomplete]);
  assert.equal(mismatch.status, 1);
  assert.match(mismatch.stderr, /Set "schema"/);
  assert.deepEqual(await readFile(generated), first);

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
  const built = path.join(configDir, 'built');
  succeeds(run([path.join(root, 'node_modules/typescript/bin/tsc'), '--project', project,
    '--noEmit', 'false', '--outDir', built]));
  const { chooseTable, readEntryIds } = await import(pathToFileURL(path.join(built, 'usage.js')));

  succeeds(run([prismaCli, 'db', 'push', ...args, ...(prisma7 ? [] : ['--skip-generate'])], { env }));
  const prisma = await connect(built, url);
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
