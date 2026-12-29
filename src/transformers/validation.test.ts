import assert from "node:assert";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { validateRPCDocument } from "../index.js";

const doc = {
	yarpc: "1.0.0",
	info: { title: "Widgets", version: "1" },
	components: {},
	operations: {},
};

test("validates a document without resolving references or changing it", () => {
	const source = {
		...doc,
		operations: {
			queries: {
				search: {
					input: { schema: { $ref: "custom:SearchInput" } },
					output: { statusCode: 204 },
					errors: { default: { description: "Failure" } },
				},
			},
		},
	};
	const original = structuredClone(source);
	validateRPCDocument(source);
	assert.deepStrictEqual(source, original);
});

test("reports the location of invalid document fields", () => {
	assert.throws(() => validateRPCDocument(null), /Document/);
	assert.throws(() => validateRPCDocument({ ...doc, info: {} }), /info\.title/);
	assert.throws(
		() => validateRPCDocument({ ...doc, components: [] }),
		/components/,
	);
	assert.throws(
		() => validateRPCDocument({ ...doc, operations: { query: {} } }),
		/operations\.query/,
	);
	assert.throws(
		() => validateRPCDocument({ ...doc, operations: { queries: [] } }),
		/operations\.queries/,
	);
});

test("identifies malformed operations by group, ID and field", () => {
	const cases: [unknown, string][] = [
		[null, ""],
		[{ path: "invalid" }, ".path"],
		[{ input: {} }, ".input.schema"],
		[{ input: { schema: { type: "object" } } }, ".input.schema.properties"],
		[{ input: { schema: { $ref: 1 } } }, ".input.schema.$ref"],
		[
			{
				input: {
					schema: { $ref: "custom:Input" },
					parameters: { id: { in: "url" } },
				},
			},
			".input.parameters.id.in",
		],
		[{ output: { statusCode: 200.5 } }, ".output.statusCode"],
		[{ output: { schema: "string" } }, ".output.schema"],
		[{ errors: { 400: {} } }, ".errors.400.description"],
		[{ errors: { bad: { description: "failure" } } }, ".errors.bad"],
	];
	for (const [operation, suffix] of cases) {
		const source = { ...doc, operations: { queries: { search: operation } } };
		assert.throws(
			() => validateRPCDocument(source),
			(error: Error) =>
				error.message.startsWith(`operations.queries.search${suffix} `),
		);
	}
});

test("--validate-only reads stdin and emits no OpenAPI document", () => {
	const validate = (input: string) =>
		spawnSync(
			process.execPath,
			[
				"--import",
				"tsx",
				"src/bin/yarpc-cli.ts",
				"--input",
				"-",
				"--output",
				"-",
				"--validate-only",
			],
			{ input, encoding: "utf8" },
		);

	const valid = validate(JSON.stringify(doc));
	assert.strictEqual(valid.status, 0, valid.stderr);
	assert.strictEqual(valid.stdout, "");
	const invalid = validate("yarpc: 1.0.0\ninfo: {}");
	assert.notStrictEqual(invalid.status, 0);
	assert.match(invalid.stderr, /info\.title/);
});
