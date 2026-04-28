import {
	V2Query,
	COURSE_M_FIELDS,
	COURSE_S_FIELDS,
	FACILITIES_M_FIELDS,
	FACILITIES_S_FIELDS,
	isMixedKindField,
	isPlainObject,
} from "../models/searchTypes";

export function parseV2Query(queryObj: any, kind: string): { valid: boolean; error?: string; query?: V2Query } {
	if (!queryObj || typeof queryObj !== "object") {
		return { valid: false, error: "WHERE must be an object with at most one FILTER" };
	}

	if (!("WHERE" in queryObj)) {
		return { valid: false, error: "Missing WHERE" };
	}

	if (!("OPTIONS" in queryObj)) {
		return { valid: false, error: "Missing OPTIONS" };
	}

	const query: V2Query = {
		WHERE: queryObj.WHERE,
		OPTIONS: { COLUMNS: [] },
	};

	if (queryObj.TRANSFORMATIONS) {
		query.TRANSFORMATIONS = queryObj.TRANSFORMATIONS;
	}

	// Determine valid fields for this kind
	const mFields = kind === "facilities" ? FACILITIES_M_FIELDS : COURSE_M_FIELDS;
	const sFields = kind === "facilities" ? FACILITIES_S_FIELDS : COURSE_S_FIELDS;
	const validKeys = Array.from(mFields).concat(Array.from(sFields));

	const where = queryObj.WHERE;
	if (!isPlainObject(where)) {
		return { valid: false, error: "WHERE must be an object with at most one FILTER" };
	}
	const whereKeys = Object.keys(where);
	if (whereKeys.length > 1) {
		return { valid: false, error: "WHERE must be an object with at most one FILTER" };
	}
	if (whereKeys.length === 1) {
		const whereError = validateV2Filter(where, kind);
		if (whereError) {
			return { valid: false, error: whereError };
		}
	}

	const options = queryObj.OPTIONS;
	if (!isPlainObject(options)) {
		return { valid: false, error: "OPTIONS must be an object with COLUMNS and optional ORDER" };
	}
	const optionKeys = Object.keys(options);
	for (const key of optionKeys) {
		if (key !== "COLUMNS" && key !== "ORDER") {
			return { valid: false, error: "OPTIONS must be an object with COLUMNS and optional ORDER" };
		}
	}

	if (!("COLUMNS" in options)) {
		return { valid: false, error: "Missing COLUMNS" };
	}

	const columns = options.COLUMNS;
	if (!Array.isArray(columns) || columns.length === 0) {
		return { valid: false, error: "Missing COLUMNS" };
	}

	// First, validate TRANSFORMATIONS if present to get valid apply keys
	const applyKeysSet = new Set<string>();
	if (queryObj.TRANSFORMATIONS) {
		const trans = queryObj.TRANSFORMATIONS;

		if (!isPlainObject(trans)) {
			return { valid: false, error: "TRANSFORMATIONS must be an object" };
		}

		if (!("GROUP" in trans)) {
			return { valid: false, error: "Missing GROUP in TRANSFORMATIONS" };
		}
		if (!("APPLY" in trans)) {
			return { valid: false, error: "Missing APPLY in TRANSFORMATIONS" };
		}

		const groupArray = trans.GROUP;
		if (!Array.isArray(groupArray) || groupArray.length === 0) {
			return { valid: false, error: "GROUP must be a non-empty array" };
		}

		for (const g of groupArray) {
			if (typeof g !== "string") {
				return { valid: false, error: "Unknown key in GROUP" };
			}
			if (!validKeys.includes(g)) {
				if (isMixedKindField(g, kind)) {
					return { valid: false, error: "Cannot mix course_offerings and facilities fields in one query" };
				}
				return { valid: false, error: "Unknown key in GROUP" };
			}
		}

		if (!Array.isArray(trans.APPLY)) {
			return { valid: false, error: "APPLY must be an array" };
		}

		for (const rule of trans.APPLY) {
			if (!isPlainObject(rule)) {
				return { valid: false, error: "APPLYRULE must be an object" };
			}
			const ruleKeys = Object.keys(rule);
			if (ruleKeys.length !== 1) {
				return { valid: false, error: "APPLYRULE must have exactly one key" };
			}
			const applyKey = ruleKeys[0];
			if (applyKey.length === 0 || applyKey.includes("_")) {
				return { valid: false, error: "applykey cannot be empty or contain underscore" };
			}
			if (applyKeysSet.has(applyKey)) {
				return { valid: false, error: "Duplicate applykey in APPLY" };
			}
			applyKeysSet.add(applyKey);

			const applyVal = rule[applyKey];
			if (!isPlainObject(applyVal)) {
				return { valid: false, error: "APPLYRULE value must be an object" };
			}
			const opKeys = Object.keys(applyVal);
			if (opKeys.length !== 1) {
				return { valid: false, error: "APPLYRULE value must have exactly one aggregation operator" };
			}
			const op = opKeys[0];
			if (!["MAX", "MIN", "AVG", "SUM", "COUNT"].includes(op)) {
				return { valid: false, error: "Invalid APPLYTOKEN (must be MAX, MIN, AVG, COUNT, or SUM)" };
			}

			const fieldName = applyVal[op];
			if (typeof fieldName !== "string") {
				return { valid: false, error: "APPLYRULE must apply aggregation to a valid KEY" };
			}
			if (!validKeys.includes(fieldName)) {
				if (isMixedKindField(fieldName, kind)) {
					return { valid: false, error: "Cannot mix course_offerings and facilities fields in one query" };
				}
				return { valid: false, error: "APPLYRULE must apply aggregation to a valid KEY" };
			}

			if (op !== "COUNT" && !mFields.has(fieldName)) {
				return { valid: false, error: "MAX/MIN/AVG/SUM can only be applied to mfields" };
			}
		}
	}

	for (const col of columns) {
		if (typeof col !== "string") {
			return { valid: false, error: "Unknown key in COLUMNS" };
		}
		if (!validKeys.includes(col) && !applyKeysSet.has(col)) {
			if (isMixedKindField(col, kind)) {
				return { valid: false, error: "Cannot mix course_offerings and facilities fields in one query" };
			}
			return { valid: false, error: "Unknown key in COLUMNS" };
		}
		query.OPTIONS.COLUMNS.push(col);
	}

	if ("ORDER" in options) {
		const orderVal = options.ORDER;
		if (typeof orderVal === "string") {
			if (!columns.includes(orderVal)) {
				return { valid: false, error: "ORDER must be a key in COLUMNS" };
			}
			query.OPTIONS.ORDER = orderVal;
		} else if (isPlainObject(orderVal)) {
			const dir = (orderVal as any).dir;
			const keys = (orderVal as any).keys;
			if (dir !== "UP" && dir !== "DOWN") {
				return { valid: false, error: "Invalid sort direction (must be UP or DOWN)" };
			}
			if (!Array.isArray(keys) || keys.length === 0) {
				return { valid: false, error: "All ORDER keys must be in COLUMNS" };
			}
			for (const k of keys) {
				if (!columns.includes(k)) {
					return { valid: false, error: "All ORDER keys must be in COLUMNS" };
				}
			}
			query.OPTIONS.ORDER = { dir: dir as "UP" | "DOWN", keys };
		} else {
			return { valid: false, error: "ORDER must be a key in COLUMNS" };
		}
	}

	// Check that all COLUMNS are in GROUP or APPLY if TRANSFORMATIONS is present
	if (queryObj.TRANSFORMATIONS) {
		const trans = queryObj.TRANSFORMATIONS;
		const groupArray = (trans as any).GROUP || [];
		for (const col of columns) {
			if (!groupArray.includes(col) && !applyKeysSet.has(col)) {
				return { valid: false, error: "When TRANSFORMATIONS is present, all COLUMNS must be in GROUP or APPLY" };
			}
		}
	}

	return { valid: true, query };
}

function validateV2Filter(filter: any, kind: string): string | null {
	const mFields = kind === "facilities" ? FACILITIES_M_FIELDS : COURSE_M_FIELDS;
	const sFields = kind === "facilities" ? FACILITIES_S_FIELDS : COURSE_S_FIELDS;

	if (!isPlainObject(filter)) {
		return "WHERE must be an object with at most one FILTER";
	}

	const keys = Object.keys(filter);
	if (keys.length !== 1) {
		return "WHERE must be an object with at most one FILTER";
	}

	const op = keys[0];
	if (op === "AND" || op === "OR") {
		const list = filter[op];
		if (!Array.isArray(list) || list.length === 0) {
			return `${op} must be a non-empty array of FILTER objects`;
		}
		for (const entry of list) {
			if (!isPlainObject(entry)) {
				return `${op} must be a non-empty array of FILTER objects`;
			}
			const nestedError = validateV2Filter(entry, kind);
			if (nestedError) {
				return nestedError;
			}
		}
		return null;
	}

	if (op === "NOT") {
		const inner = filter.NOT;
		if (!isPlainObject(inner)) {
			return "NOT must be a FILTER object";
		}
		return validateV2Filter(inner, kind);
	}

	if (op === "LT" || op === "GT" || op === "EQ") {
		const cond = filter[op];
		if (!isPlainObject(cond)) {
			return `${op} must be an object with one mfield of type number`;
		}
		const condKeys = Object.keys(cond);
		if (condKeys.length !== 1) {
			return `${op} must be an object with one mfield of type number`;
		}
		const field = condKeys[0];
		const value = cond[field];
		if (isMixedKindField(field, kind)) {
			return "Cannot mix course_offerings and facilities fields in one query";
		}
		if (!mFields.has(field) || typeof value !== "number") {
			return `${op} must be an object with one mfield of type number`;
		}
		return null;
	}

	if (op === "IS") {
		const cond = filter.IS;
		if (!isPlainObject(cond)) {
			return "IS must be an object with one sfield of type string";
		}
		const condKeys = Object.keys(cond);
		if (condKeys.length !== 1) {
			return "IS must be an object with one sfield of type string";
		}
		const field = condKeys[0];
		const value = cond[field];
		if (isMixedKindField(field, kind)) {
			return "Cannot mix course_offerings and facilities fields in one query";
		}
		if (!sFields.has(field) || typeof value !== "string") {
			return "IS must be an object with one sfield of type string";
		}
		const inner = value.replace(/^\*|\*$/g, "");
		if (inner.includes("*")) {
			return "IS asterisks can only be first or last character";
		}
		return null;
	}

	return "WHERE must be an object with at most one FILTER";
}
