export interface SectionData {
	id: string;
	instructor: string;
	year: number;
	avg: number;
	pass: number;
	fail: number;
	audit: number;
	dept?: string;
	code?: string;
	title?: string;
	[key: string]: any;
}

export interface DatasetJob {
	id: string;
	status: "processing" | "completed" | "failed";
	kind: string;
	message: string;
	stats?: {
		files_total: number;
		files_processed: number;
		files_skipped: number;
		courses_seen: number;
		courses_added: number;
		courses_modified: number;
		sections_seen: number;
		sections_added: number;
		sections_modified: number;
	};
}

export interface QueryFilter {
	[key: string]: any;
}

export interface QueryOptions {
	COLUMNS: string[];
	ORDER?: string;
}

export interface Query {
	WHERE: QueryFilter;
	OPTIONS: QueryOptions;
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

export interface SearchRequestBody {
	kind: string;
	query: Query;
}

export interface PaginatedResults {
	items: SectionData[];
	total: number;
}
