import { DataStore, V2Query, QueryFilter, V2_MAX_RESULTS } from "../models/searchTypes";
import { TooManyResultsError, ValidationError } from "../models/errors";
import { SearchRepository } from "./searchRepository";
import { parseV2Query } from "./queryParser";

export interface SearchService {
	search(kind: "course_offerings" | "facilities", rawQuery: any): Promise<Record<string, any>[]>;
}

export function createSearchService(repository: SearchRepository): SearchService {
	return {
		async search(kind, rawQuery) {
			const parseResult = parseV2Query(rawQuery, kind);
			if (!parseResult.valid) {
				throw new ValidationError(parseResult.error!);
			}

			const query = parseResult.query!;
			const data = await repository.getDataStore();
			const flatRecords =
				kind === "course_offerings" ? flattenCourseRecords(data) : flattenFacilityRecords(data);
			return executeSearch(flatRecords, query, kind);
		},
	};
}

function flattenCourseRecords(data: DataStore): Record<string, any>[] {
	const records: Record<string, any>[] = [];
	for (const courseId of Object.keys(data.courses).sort()) {
		const course = data.courses[courseId];
		const sectionsArray = Object.values(course.sections).sort((a, b) => a.id.localeCompare(b.id));
		for (const section of sectionsArray) {
			records.push({
				...course,
				...section,
				title: course.title,
				dept: course.dept,
				code: course.code,
			});
		}
	}
	return records;
}

function flattenFacilityRecords(data: DataStore): Record<string, any>[] {
	const records: Record<string, any>[] = [];
	for (const buildingId of Object.keys(data.buildings).sort()) {
		const building = data.buildings[buildingId];
		for (const roomId of Object.keys(building.rooms).sort()) {
			const room = building.rooms[roomId];
			records.push({ ...building, ...room, building: buildingId });
		}
	}
	return records;
}

function executeSearch(records: Record<string, any>[], query: V2Query, kind: string): Record<string, any>[] {
	const results: Record<string, any>[] = [];

	if (query.TRANSFORMATIONS) {
		// Group + Apply path
		const groups: { [key: string]: Record<string, any>[] } = {};

		for (const record of records) {
			if (evaluateV2Filter(record, query.WHERE, kind)) {
				const groupKeys: string[] = query.TRANSFORMATIONS.GROUP;
				const groupKey = groupKeys.map((k: string) => record[k]).join("|");
				if (!groups[groupKey]) {
					groups[groupKey] = [];
				}
				groups[groupKey].push(record);
			}
		}

		for (const groupKey of Object.keys(groups)) {
			const groupItems = groups[groupKey];
			const result: Record<string, any> = {};

			// Add GROUP keys
			const groupKeys = query.TRANSFORMATIONS!.GROUP;
			if (groupItems.length > 0) {
				for (const k of groupKeys) {
					result[k] = groupItems[0][k];
				}
			}

			// Apply aggregations
			for (const applyRule of query.TRANSFORMATIONS!.APPLY) {
				const applyKeyName = Object.keys(applyRule)[0];
				const op = Object.keys(applyRule[applyKeyName])[0];
				const fieldName = applyRule[applyKeyName][op];
				result[applyKeyName] = applyAggregation(groupItems, op, fieldName);
			}

			results.push(result);

			if (results.length > V2_MAX_RESULTS) {
				throw new TooManyResultsError(V2_MAX_RESULTS);
			}
		}
	} else {
		// Non-transformation path: filter + project
		for (const record of records) {
			if (evaluateV2Filter(record, query.WHERE, kind)) {
				const result: Record<string, any> = {};
				for (const col of query.OPTIONS.COLUMNS) {
					result[col] = record[col];
				}
				results.push(result);

				if (results.length > V2_MAX_RESULTS) {
					throw new TooManyResultsError(V2_MAX_RESULTS);
				}
			}
		}
	}

	// Sort
	sortResults(results, query.OPTIONS.ORDER);

	return results;
}

function applyAggregation(groupItems: Record<string, any>[], op: string, fieldName: string): number {
	if (op === "MAX") {
		return Math.max(...groupItems.map((item) => item[fieldName]));
	}
	if (op === "MIN") {
		return Math.min(...groupItems.map((item) => item[fieldName]));
	}
	if (op === "AVG") {
		const sum = groupItems.reduce((acc, item) => acc + (item[fieldName] || 0), 0);
		return Number((sum / groupItems.length).toFixed(2));
	}
	if (op === "SUM") {
		const sum = groupItems.reduce((acc, item) => acc + (item[fieldName] || 0), 0);
		return Number(sum.toFixed(2));
	}
	if (op === "COUNT") {
		const uniqueValues = new Set(groupItems.map((item) => item[fieldName]));
		return uniqueValues.size;
	}
	return 0;
}

function sortResults(results: Record<string, any>[], order: V2Query["OPTIONS"]["ORDER"]): void {
	if (!order) return;

	if (typeof order === "string") {
		const orderKey = order;
		results.sort((a, b) => {
			if (a[orderKey] < b[orderKey]) return -1;
			if (a[orderKey] > b[orderKey]) return 1;
			return 0;
		});
	} else {
		const { dir, keys } = order;
		results.sort((a, b) => {
			for (const k of keys) {
				if (a[k] < b[k]) return dir === "UP" ? -1 : 1;
				if (a[k] > b[k]) return dir === "UP" ? 1 : -1;
			}
			return 0;
		});
	}
}

function evaluateV2Filter(obj: Record<string, any>, filter: QueryFilter, kind: string): boolean {
	if (!filter || typeof filter !== "object") {
		return true;
	}

	if ("AND" in filter) {
		const filters = filter.AND;
		if (!Array.isArray(filters)) return false;
		return filters.every((f: QueryFilter) => evaluateV2Filter(obj, f, kind));
	}

	if ("OR" in filter) {
		const filters = filter.OR;
		if (!Array.isArray(filters)) return false;
		return filters.some((f: QueryFilter) => evaluateV2Filter(obj, f, kind));
	}

	if ("NOT" in filter) {
		return !evaluateV2Filter(obj, filter.NOT, kind);
	}

	for (const [op, condition] of Object.entries(filter)) {
		if (!condition || typeof condition !== "object") continue;

		for (const [key, value] of Object.entries(condition)) {
			const fieldValue = obj[key];

			if (op === "GT") {
				if (typeof value === "number" && typeof fieldValue === "number" && fieldValue <= value) {
					return false;
				}
			} else if (op === "LT") {
				if (typeof value === "number" && typeof fieldValue === "number" && fieldValue >= value) {
					return false;
				}
			} else if (op === "EQ") {
				if (typeof value === "number" && typeof fieldValue === "number" && fieldValue !== value) {
					return false;
				}
			} else if (op === "IS") {
				if (typeof value === "string" && typeof fieldValue === "string") {
					if (value.startsWith("*") && value.endsWith("*")) {
						const pattern = value.slice(1, -1);
						if (!fieldValue.includes(pattern)) return false;
					} else if (value.startsWith("*")) {
						const pattern = value.slice(1);
						if (!fieldValue.endsWith(pattern)) return false;
					} else if (value.endsWith("*")) {
						const pattern = value.slice(0, -1);
						if (!fieldValue.startsWith(pattern)) return false;
					} else {
						if (fieldValue !== value) return false;
					}
				}
			}
		}
	}

	return true;
}
