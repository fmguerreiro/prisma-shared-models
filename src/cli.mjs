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
  const output = resolve(dirname(path), config.output);
  const require = createRequire(output);
  let models;
  try {
    models = require("@prisma/client").Prisma?.dmmf?.datamodel?.models;
  } catch (error) {
    throw new Error(`Cannot load @prisma/client. Run prisma generate first. ${error.message}`);
  }
  if (!models?.length) throw new Error("No generated Prisma models found. Run prisma generate first.");
  const source = render(models, config.groups);
  if (readOutput(output) === source) return;
  if (values.check) {
    throw new Error(`${config.output} is missing or stale. Run prisma-shared-models ${JSON.stringify(positionals[0])}.`);
  }
  replaceOutput(output, source);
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
