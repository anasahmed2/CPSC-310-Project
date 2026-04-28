import fs from "fs/promises";
import path from "path";
import { DataStore, isPlainObject } from "../models/searchTypes";

export interface SearchRepository {
	getDataStore(): Promise<DataStore>;
}

export function createSearchRepository(datadir: string): SearchRepository {
	return {
		async getDataStore(): Promise<DataStore> {
			try {
				const raw = await fs.readFile(path.join(datadir, "data.json"), "utf-8");
				const parsed = JSON.parse(raw);
				return {
					courses: isPlainObject(parsed?.courses) ? parsed.courses : {},
					buildings: isPlainObject(parsed?.buildings) ? parsed.buildings : {},
				};
			} catch {
				return { courses: {}, buildings: {} };
			}
		},
	};
}
