import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { sep } from "node:path";
import { test } from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import cases from "./tests/cases.json" with { type: "json" };

const ajv = new Ajv2020();
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
for (const path of globSync("*/*.schema.json")) {
  ajv.addSchema(
    read(path),
    path.split(sep).join("/").replace(".schema.json", ""),
  );
}

for (const [i, { schema, value, valid }] of cases.entries()) {
  test(`${schema} case ${i}`, () => {
    assert.equal(ajv.validate(schema, value), valid, ajv.errorsText());
  });
}

for (const path of globSync("examples/*/*.json")) {
  test(path, () => {
    const schema = path.split(sep).slice(1).join("/").replace(".json", "");
    assert.ok(ajv.validate(schema, read(path)), ajv.errorsText());
  });
}
