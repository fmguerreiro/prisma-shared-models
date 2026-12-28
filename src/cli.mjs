#!/usr/bin/env node
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { render } from "./render.mjs";

const usage = "Usage: prisma-shared-models [--check] <config.json>";

function run() {
  const { values, positionals } = parseArgs({
    options: { check: { type: "boolean" }, help: { type: "boolean", short: "h" } },
    allowPositionals: true,
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  if (positionals.length !== 1) throw new Error(usage);
  const path = resolve(positionals[0]);
  const config = JSON.parse(readFileSync(path, "utf8"));
  if (typeof config?.output !== "string" || !config.output.endsWith(".ts")) {
    throw new Error("Configure an output path ending in .ts.");
  }
  if (config.client !== undefined && config.client !== "@prisma/client" && config.schema === undefined) {
    throw new Error('Set "schema" when importing from a custom "client" path.');
  }
  const output = resolve(dirname(path), config.output);
  const require = createRequire(output);
  const models = config.schema === undefined
    ? clientModels(require)
    : schemaModels(require, resolve(dirname(path), config.schema));
  const source = render(models, config.groups, config.client);
  if (readOutput(output) === source) return;
  if (values.check) {
    throw new Error(`${config.output} is missing or stale. Run prisma-shared-models ${JSON.stringify(positionals[0])}.`);
  }
  replaceOutput(output, source);
}

function clientModels(require) {
  const hint = 'For Prisma 7, set "schema" and "client" in the config.';
  let models;
  try {
    models = require("@prisma/client").Prisma?.dmmf?.datamodel?.models;
  } catch (error) {
    throw new Error(`Cannot load @prisma/client. Run prisma generate first. ${hint} ${error.message}`);
  }
  if (!models?.length) throw new Error(`No generated Prisma models found. Run prisma generate first. ${hint}`);
  if (models.some((model) => model.fields.some((field) => field.isRequired === undefined || field.isList === undefined))) {
    throw new Error(`The generated client omits column metadata. ${hint}`);
  }
  return models;
}

function schemaModels(require, path) {
  let parser;
  try {
    parser = require("@prisma/get-dmmf");
  } catch (error) {
    throw new Error(`Install @prisma/get-dmmf@7.10.1 to read a Prisma 7 schema. ${error.message}`);
  }
  const result = parser.getDMMF({ datamodel: readFileSync(path, "utf8") });
  if (result.error) throw new Error(`Cannot parse ${path}: ${result.error.message}`);
  return result.datamodel.models;
}

function readOutput(path) {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

function replaceOutput(path, source) {
  const temporary = mkdtempSync(join(dirname(path), ".prisma-shared-models-"));
  try {
    const file = join(temporary, "output.ts");
    writeFileSync(file, source);
    renameSync(file, path);
  } finally {
    rmSync(temporary, { recursive: true });
  }
}

try {
  run();
} catch (error) {
  console.error(`prisma-shared-models: ${error.message}`);
  process.exitCode = 1;
}
