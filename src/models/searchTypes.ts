export interface QueryFilter {
	[key: string]: any;
}

export interface V2QueryOptions {
	COLUMNS: string[];
	ORDER?: string | { dir: "UP" | "DOWN"; keys: string[] };
}

export interface V2Query {
	WHERE: QueryFilter;
	OPTIONS: V2QueryOptions;
	TRANSFORMATIONS?: {
		GROUP: string[];
		APPLY: Array<{ [key: string]: { [op: string]: string } }>;
	};
}

export interface ValidatedV2SearchRequest {
	kind: "course_offerings" | "facilities";
	query: any;
}

export interface SectionData {
	id: string;
	instructor: string;
	year: number;
	avg: number;
	pass: number;
	fail: number;
	audit: number;
}

export interface CourseData {
	id: string;
	title: string;
	dept: string;
	code: string;
	sections: { [sectionId: string]: SectionData };
}

export interface RoomData {
	id: string;
	building: string;
	number: string;
	type: string;
	furniture: string;
	href: string;
	seats: number;
}

export interface BuildingData {
	id: string;
	name: string;
	address: string;
	lat: number;
	lon: number;
	rooms: { [roomId: string]: RoomData };
}

export interface DataStore {
	courses: { [courseId: string]: CourseData };
	buildings: { [buildingId: string]: BuildingData };
}

// Field constants
export const COURSE_M_FIELDS = new Set(["avg", "pass", "fail", "audit", "year"]);
export const COURSE_S_FIELDS = new Set(["title", "dept", "code", "instructor"]);
export const FACILITIES_M_FIELDS = new Set(["lat", "lon", "seats"]);
export const FACILITIES_S_FIELDS = new Set(["address", "building", "furniture", "href", "name", "number", "type"]);

export const V2_MAX_RESULTS = 5000;

export function isMixedKindField(field: string, kind: string): boolean {
	if (kind === "facilities") {
		return COURSE_M_FIELDS.has(field) || COURSE_S_FIELDS.has(field);
	}
	return FACILITIES_M_FIELDS.has(field) || FACILITIES_S_FIELDS.has(field);
}

export function isPlainObject(value: unknown): value is Record<string, any> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
