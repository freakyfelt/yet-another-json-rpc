import { HttpMethods, RPCDocument } from "./types/index.js";

function checkObject(
	value: unknown,
	path: string,
): asserts value is Record<string, unknown> {
	if (!value || typeof value !== "object" || Array.isArray(value)) {
		throw new Error(`${path} must be an object`);
	}
}

function checkString(value: unknown, path: string): asserts value is string {
	if (typeof value !== "string" || !value.trim()) {
		throw new Error(`${path} must be a non-empty string`);
	}
}

function checkOption(value: unknown, path: string, choices: readonly string[]) {
	if (value !== undefined && !choices.some((choice) => choice === value)) {
		throw new Error(`${path} must be one of ${choices.join(", ")}`);
	}
}

function checkSchema(schema: unknown, path: string, input = false) {
	checkObject(schema, path);
	if ("$ref" in schema) {
		checkString(schema.$ref, `${path}.$ref`);
	} else if (input) {
		if (schema.type !== "object") {
			throw new Error(`${path} must be an object schema or a reference`);
		}
		checkObject(schema.properties, `${path}.properties`);
	}
}

function checkInput(input: unknown, path: string) {
	checkObject(input, path);
	checkSchema(input.schema, `${path}.schema`, true);
	if (input.parameters === undefined) return;

	checkObject(input.parameters, `${path}.parameters`);
	for (const [name, parameter] of Object.entries(input.parameters)) {
		const field = `${path}.parameters.${name}`;
		checkObject(parameter, field);
		checkOption(parameter.in, `${field}.in`, [
			"query",
			"path",
			"header",
			"cookie",
			"body",
		]);
	}
}

function checkErrors(errors: unknown, path: string) {
	checkObject(errors, path);
	for (const [code, response] of Object.entries(errors)) {
		if (code.startsWith("x-")) continue;
		const field = `${path}.${code}`;
		if (!/^(default|[1-5](\d\d|XX))$/.test(code)) {
			throw new Error(`${field} is not a valid response key`);
		}
		checkObject(response, field);
		if ("$ref" in response) {
			checkString(response.$ref, `${field}.$ref`);
		} else {
			checkString(response.description, `${field}.description`);
		}
	}
}

function checkOperation(operation: unknown, path: string) {
	checkObject(operation, path);
	const { method, path: url, input, output, errors } = operation;
	checkOption(method, `${path}.method`, HttpMethods);
	if (url !== undefined && (typeof url !== "string" || !url.startsWith("/"))) {
		throw new Error(`${path}.path must start with /`);
	}
	if (input !== undefined) checkInput(input, `${path}.input`);
	if (errors !== undefined) checkErrors(errors, `${path}.errors`);
	if (output !== undefined) {
		checkObject(output, `${path}.output`);
		if (output.schema !== undefined)
			checkSchema(output.schema, `${path}.output.schema`);
		const code = output.statusCode;
		if (
			code !== undefined &&
			(typeof code !== "number" ||
				!Number.isInteger(code) ||
				code < 100 ||
				code > 599)
		) {
			throw new Error(`${path}.output.statusCode must be an HTTP status code`);
		}
	}
}

/** Check YARPC structure without transforming operations or resolving references. */
export function validateRPCDocument(doc: unknown): asserts doc is RPCDocument {
	checkObject(doc, "Document");
	if (typeof doc.yarpc !== "string") {
		throw new Error("Missing required yarpc version");
	}
	if (doc.yarpc !== "1.0.0") {
		throw new Error(`Unsupported YARPC version: ${doc.yarpc}`);
	}

	checkObject(doc.info, "info");
	checkString(doc.info.title, "info.title");
	checkString(doc.info.version, "info.version");
	checkObject(doc.components, "components");
	if (doc.paths !== undefined) checkObject(doc.paths, "paths");
	checkObject(doc.operations, "operations");
	for (const [kind, operations] of Object.entries(doc.operations)) {
		if (kind.startsWith("x-")) continue;
		if (kind !== "queries" && kind !== "mutations") {
			throw new Error(`Unknown operation group: operations.${kind}`);
		}
		checkObject(operations, `operations.${kind}`);
		for (const [id, operation] of Object.entries(operations)) {
			checkString(id, `operations.${kind} operation ID`);
			checkOperation(operation, `operations.${kind}.${id}`);
		}
	}
}
