import assert from "node:assert/strict";
import { test } from "node:test";
import { render } from "../src/render.mjs";

const field = (name, overrides) => ({
  name, kind: "scalar", type: "Int", isRequired: true, isList: false, ...overrides,
});
const model = (name, ...fields) => ({ name, fields, uniqueIndexes: [], primaryKey: null });
const group = (operations, options = {}) => ({ Entry: { models: ["Draft", "Archive"], operations, ...options } });

test("shares only columns matching by name, kind, type, nullability and listness", () => {
  const source = render([
    model("Draft", field("id"), field("mismatch"), field("nullable"), field("many"), field("draftOnly"),
      field("relation", { kind: "object" }), field("status", { kind: "enum", type: "Status" })),
    model("Archive", field("id"), field("mismatch", { type: "String" }), field("nullable", { isRequired: false }),
      field("many", { isList: true }), field("relation", { kind: "object" }), field("status", { kind: "scalar" })),
  ], group(["findMany"]));
  assert.match(source, /type EntryColumns = "id";/);
});

test("lists the missing model and advises regenerating the client", () => {
  assert.throws(() => render([model("Draft", field("id"))], group(["findMany"])), /Entry: unknown model "Archive"; regenerate/);
});

test("reports unsupported column types with the model and column names", () => {
  const models = [model("Draft", field("point", { kind: "unsupported", type: "point" })), model("Archive", field("id"))];
  assert.throws(() => render(models, group(["findMany"])), /unsupported column type point on Draft.point/);
});

test("rejects a group without shared columns", () => {
  const models = [model("Draft", field("draft")), model("Archive", field("archive"))];
  assert.throws(() => render(models, group(["deleteMany"])), /Entry: no shared columns/);
});

for (const operation of ["create", "upsert"]) {
  test(`${operation} rejects a required, non-shared column`, () => {
    const id = field("id", { isId: true, hasDefaultValue: true });
    const models = [model("Draft", id), model("Archive", id, field("required"))];
    assert.throws(() => render(models, group([operation])), /required column Archive.required is not shared/);
  });
}

test("upsert rejects uniqueness under different Prisma input key names", () => {
  const draft = { ...model("Draft", field("a"), field("b")), uniqueIndexes: [{ name: null, fields: ["a", "b"] }] };
  const archive = { ...draft, name: "Archive", uniqueIndexes: [{ name: "different", fields: ["a", "b"] }] };
  assert.throws(() => render([draft, archive], group(["upsert"])), /no shared unique key for upsert/);
});

test("upsert accepts a named compound key with the same fields in a different order", () => {
  const draft = { ...model("Draft", field("a"), field("b")), uniqueIndexes: [{ name: "pair", fields: ["a", "b"] }] };
  const archive = { ...draft, name: "Archive", uniqueIndexes: [{ name: "pair", fields: ["b", "a"] }] };
  assert.match(render([draft, archive], group(["upsert"])), /Required<Pick<Prisma\.ArchiveWhereUniqueInput, "pair">>/);
});

test("create distinguishes required composites from relations", () => {
  const id = field("id");
  const relation = field("owner", { kind: "object", type: "Owner", relationName: "OwnerEntries" });
  const address = field("address", { kind: "object", type: "Address" });
  const source = render([model("Draft", id, relation), model("Archive", id, relation)], group(["create"]));
  assert.match(source, /type EntryColumns = "id";/);
  assert.throws(() => render([model("Draft", id, address), model("Archive", id)], group(["create"])),
    /required composite Draft.address is not shared/);
});

test("upsert uses Prisma's synthesized name for a compound key", () => {
  const keys = [{ name: null, fields: ["a", "b"] }];
  const models = ["Draft", "Archive"].map((name) => ({ ...model(name, field("a"), field("b")), uniqueIndexes: keys }));
  assert.match(render(models, group(["upsert"])), /Required<Pick<Prisma\.ArchiveWhereUniqueInput, "a_b">>/);
});

test("findMany rejects a selection outside the shared columns", () => {
  const models = [model("Draft", field("id"), field("draftOnly")), model("Archive", field("id"))];
  assert.throws(() => render(models, group(["findMany"], { select: ["draftOnly"] })), /cannot select non-shared column "draftOnly"/);
});
