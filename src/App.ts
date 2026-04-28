import fs from "fs/promises";
import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import multer from "multer";
import path from "path";
import { StatusCodes } from "http-status-codes";
import JSZip from "jszip";
import crypto from "crypto";

const parse5 = require("parse5");

import { validateV2SearchRequest } from "./search/searchValidation";
import { createSearchRepository } from "./search/searchRepository";
import { createSearchService } from "./search/searchService";
import { createSearchController } from "./search/searchController";

const { OK, CREATED, NO_CONTENT, NOT_FOUND, BAD_REQUEST, UNPROCESSABLE_ENTITY, ACCEPTED } = StatusCodes;
const PAYLOAD_TOO_LARGE = 413;

/**
 * Express application.
 */
export type Application = ReturnType<typeof express>;

/**
 * Configuration options for the application.
 */
export type AppConfig = {
	/**
	 * The directory where application data will be stored enabling the application to persist data between restarts.
	 *
	 * @internal
	 * During autograding, the directory will be deleted as a means to reset the application data between tests.
	 */
	readonly datadir: string;
};

interface CourseOffering {
	id: string;
	Course: string;
	Title: string;
	Professor: string;
	Subject: string;
	Section: string;
	Year: number;
	Avg: number;
	Pass: number;
	Fail: number;
	Audit: number;
}

interface SectionData {
	id: string;
	instructor: string;
	year: number;
	avg: number;
	pass: number;
	fail: number;
	audit: number;
}

interface CourseData {
	id: string;
	title: string;
	dept: string;
	code: string;
	sections: { [sectionId: string]: SectionData };
}

interface RoomData {
	id: string;
	building: string;
	number: string;
	type: string;
	furniture: string;
	href: string;
	seats: number;
}

interface BuildingData {
	id: string;
	name: string;
	address: string;
	lat: number;
	lon: number;
	rooms: { [roomId: string]: RoomData };
}

interface DataStore {
	courses: { [courseId: string]: CourseData };
	buildings: { [buildingId: string]: BuildingData };
}

interface DatasetJob {
	id: string;
	status: "processing" | "completed" | "failed";
	kind: string;
	message: string;
	stats?: {
		files_total?: number;
		files_processed?: number;
		files_skipped?: number;
		courses_seen?: number;
		courses_added?: number;
		courses_modified?: number;
		sections_seen?: number;
		sections_added?: number;
		sections_modified?: number;
		buildings_added?: number;
		buildings_modified?: number;
		rooms_added?: number;
		rooms_modified?: number;
	};
}

interface QueryFilter {
	[key: string]: any;
}

interface QueryOptions {
	COLUMNS: string[];
	ORDER?: string;
}

interface Query {
	WHERE: QueryFilter;
	OPTIONS: QueryOptions;
}



// Course field sets (used by v1 search)
const M_FIELDS = new Set(["avg", "pass", "fail", "audit", "year"]);
const S_FIELDS = new Set(["title", "dept", "code", "instructor"]);

function generateId(): string {
	return `upload_${crypto.randomBytes(8).toString("hex")}`;
}

function getDataFilePath(datadir: string): string {
	return path.join(datadir, "data.json");
}

function getJobsFilePath(datadir: string): string {
	return path.join(datadir, "jobs.json");
}

async function readData(datadir: string): Promise<DataStore> {
	try {
		const data = await fs.readFile(getDataFilePath(datadir), "utf-8");
		const parsed = JSON.parse(data);
		return {
			courses: isPlainObject(parsed?.courses) ? parsed.courses : {},
			buildings: isPlainObject(parsed?.buildings) ? parsed.buildings : {},
		};
	} catch {
		return { courses: {}, buildings: {} };
	}
}

async function writeData(datadir: string, data: DataStore): Promise<void> {
	await fs.writeFile(getDataFilePath(datadir), JSON.stringify(data, null, 2));
}

async function readJobs(datadir: string): Promise<{ [jobId: string]: DatasetJob }> {
	try {
		const data = await fs.readFile(getJobsFilePath(datadir), "utf-8");
		return JSON.parse(data);
	} catch {
		return {};
	}
}

async function writeJobs(datadir: string, jobs: { [jobId: string]: DatasetJob }): Promise<void> {
	await fs.writeFile(getJobsFilePath(datadir), JSON.stringify(jobs, null, 2));
}

function toStringField(value: unknown): string | null {
	if (typeof value === "string") {
		return value;
	}
	if (typeof value === "number" && Number.isFinite(value)) {
		return String(value);
	}
	return null;
}

function toNumberField(value: unknown): number | null {
	if (typeof value === "number" && Number.isFinite(value)) {
		return value;
	}
	if (typeof value === "string") {
		const trimmed = value.trim();
		if (trimmed.length === 0) {
			return null;
		}
		const parsed = Number(trimmed);
		if (Number.isFinite(parsed)) {
			return parsed;
		}
	}
	return null;
}

function normalizeOffering(raw: any): CourseOffering | null {
	if (!raw || typeof raw !== "object") {
		return null;
	}

	const id = toStringField(raw.id);
	const course = toStringField(raw.Course);
	const title = toStringField(raw.Title);
	const professor = toStringField(raw.Professor);
	const subject = toStringField(raw.Subject);
	const section = toStringField(raw.Section);
	const yearNumber = toNumberField(raw.Year);
	const avg = toNumberField(raw.Avg);
	const pass = toNumberField(raw.Pass);
	const fail = toNumberField(raw.Fail);
	const audit = toNumberField(raw.Audit);

	if (
		id === null ||
		course === null ||
		title === null ||
		professor === null ||
		subject === null ||
		section === null ||
		yearNumber === null ||
		avg === null ||
		pass === null ||
		fail === null ||
		audit === null
	) {
		return null;
	}

	if (!Number.isInteger(yearNumber)) {
		return null;
	}

	return {
		id,
		Course: course,
		Title: title,
		Professor: professor,
		Subject: subject,
		Section: section,
		Year: yearNumber,
		Avg: avg,
		Pass: pass,
		Fail: fail,
		Audit: audit,
	};
}

function isPlainObject(value: unknown): value is Record<string, any> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateFilter(filter: any): string | null {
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
			const nestedError = validateFilter(entry);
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
		return validateFilter(inner);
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
		if (!M_FIELDS.has(field) || typeof value !== "number") {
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
		if (!S_FIELDS.has(field) || typeof value !== "string") {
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



async function processDataset(jobId: string, zipBuffer: Buffer, datadir: string): Promise<void> {
	const jobs = await readJobs(datadir);
	const job = jobs[jobId];

	try {
		let zip: JSZip;
		try {
			zip = await JSZip.loadAsync(zipBuffer);
		} catch {
			job.status = "failed";
			job.message = "Data is not in a valid zip format";
			await writeJobs(datadir, jobs);
			return;
		}

		const hasCoursesRoot = Object.keys(zip.files).some((f) => f === "courses/" || f.startsWith("courses/"));
		if (!hasCoursesRoot) {
			job.status = "failed";
			job.message = "Missing root courses directory";
			await writeJobs(datadir, jobs);
			return;
		}

		const courseFiles = Object.keys(zip.files).filter(
			(f) => f.startsWith("courses/") && !f.endsWith("/") && !zip.files[f].dir
		);

		const stats = {
			files_total: 0,
			files_processed: 0,
			files_skipped: 0,
			courses_seen: 0,
			courses_added: 0,
			courses_modified: 0,
			sections_seen: 0,
			sections_added: 0,
			sections_modified: 0,
		};

		const data = await readData(datadir);

		stats.files_total = courseFiles.length;

		const courseOfferings: { [courseId: string]: CourseOffering[] } = {};

		for (const filePath of courseFiles) {
			const file = zip.files[filePath];

			try {
				const content = await file.async("string");
				const parsed = JSON.parse(content);

				if (!parsed.result || !Array.isArray(parsed.result)) {
					stats.files_skipped++;
					continue;
				}

				for (const rawOffering of parsed.result) {
					const offering = normalizeOffering(rawOffering);
					if (!offering) {
						continue;
					}
					const courseId = offering.Subject + offering.Course;
					if (!courseOfferings[courseId]) {
						courseOfferings[courseId] = [];
					}
					courseOfferings[courseId].push(offering);
				}

				stats.files_processed++;
			} catch {
				stats.files_skipped++;
			}
		}

		for (const courseId of Object.keys(courseOfferings)) {
			const offerings = courseOfferings[courseId];

			// Find most recent title ONCE per course (by highest Year, then Section as tiebreaker)
			let mostRecentTitle = offerings[0].Title;
			let maxYear = offerings[0].Year;
			let maxSection = offerings[0].Section;
			for (const o of offerings) {
				const oYear = o.Year;
				if (oYear > maxYear || (oYear === maxYear && o.Section > maxSection)) {
					mostRecentTitle = o.Title;
					maxYear = oYear;
					maxSection = o.Section;
				}
			}

			stats.courses_seen++;

			// Create or update the course ONCE per unique courseId
			if (!data.courses[courseId]) {
				data.courses[courseId] = {
					id: courseId,
					title: mostRecentTitle,
					dept: offerings[0].Subject,
					code: offerings[0].Course,
					sections: {},
				};
				stats.courses_added++;
			} else {
				let modified = false;
				if (data.courses[courseId].title !== mostRecentTitle) {
					data.courses[courseId].title = mostRecentTitle;
					modified = true;
				}
				if (data.courses[courseId].dept !== offerings[0].Subject) {
					data.courses[courseId].dept = offerings[0].Subject;
					modified = true;
				}
				if (data.courses[courseId].code !== offerings[0].Course) {
					data.courses[courseId].code = offerings[0].Course;
					modified = true;
				}
				if (modified) {
					stats.courses_modified++;
				}
			}

			// Process each offering as a section
			for (const offering of offerings) {
				const sectionId = String(offering.id);
				const year = offering.Section === "overall" ? 1900 : offering.Year;

				stats.sections_seen++;

				if (!data.courses[courseId].sections[sectionId]) {
					data.courses[courseId].sections[sectionId] = {
						id: sectionId,
						instructor: offering.Professor,
						year: year,
						avg: offering.Avg,
						pass: offering.Pass,
						fail: offering.Fail,
						audit: offering.Audit,
					};
					stats.sections_added++;
				} else {
					let modified = false;
					const section = data.courses[courseId].sections[sectionId];
					if (section.instructor !== offering.Professor) {
						section.instructor = offering.Professor;
						modified = true;
					}
					if (section.year !== year) {
						section.year = year;
						modified = true;
					}
					if (section.avg !== offering.Avg) {
						section.avg = offering.Avg;
						modified = true;
					}
					if (section.pass !== offering.Pass) {
						section.pass = offering.Pass;
						modified = true;
					}
					if (section.fail !== offering.Fail) {
						section.fail = offering.Fail;
						modified = true;
					}
					if (section.audit !== offering.Audit) {
						section.audit = offering.Audit;
						modified = true;
					}
					if (modified) {
						stats.sections_modified++;
					}
				}
			}
		}

		await writeData(datadir, data);

		job.status = "completed";
		job.message = "Dataset processing complete";
		job.stats = stats;
		await writeJobs(datadir, jobs);
	} catch (error) {
		job.status = "failed";
		job.message = "Dataset processing failed";
		await writeJobs(datadir, jobs);
	}
}

function parseQueryInteger(value: unknown): { ok: boolean; value?: number } {
	if (value === undefined) {
		return { ok: true };
	}
	if (typeof value !== "string") {
		return { ok: false };
	}
	const trimmed = value.trim();
	if (trimmed.length === 0) {
		return { ok: false };
	}
	const parsed = Number(trimmed);
	if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 0) {
		return { ok: false };
	}
	return { ok: true, value: parsed };
}

function parseQuery(queryObj: any): { valid: boolean; error?: string; query?: Query } {
	if (!queryObj || typeof queryObj !== "object") {
		return { valid: false, error: "WHERE must be an object with at most one FILTER" };
	}

	if (!("WHERE" in queryObj)) {
		return { valid: false, error: "Missing WHERE" };
	}

	if (!("OPTIONS" in queryObj)) {
		return { valid: false, error: "Missing OPTIONS" };
	}

	const query: Query = {
		WHERE: queryObj.WHERE,
		OPTIONS: { COLUMNS: [] },
	};

	const where = queryObj.WHERE;
	if (!isPlainObject(where)) {
		return { valid: false, error: "WHERE must be an object with at most one FILTER" };
	}
	const whereKeys = Object.keys(where);
	if (whereKeys.length > 1) {
		return { valid: false, error: "WHERE must be an object with at most one FILTER" };
	}
	if (whereKeys.length === 1) {
		const whereError = validateFilter(where);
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

	const validKeys = ["title", "dept", "code", "instructor", "avg", "pass", "fail", "audit", "year"];
	for (const col of columns) {
		if (typeof col !== "string" || !validKeys.includes(col)) {
			return { valid: false, error: "Unknown key in COLUMNS" };
		}
		query.OPTIONS.COLUMNS.push(col);
	}

	if ("ORDER" in options) {
		if (typeof options.ORDER !== "string" || !columns.includes(options.ORDER)) {
			return { valid: false, error: "ORDER must be a key in COLUMNS" };
		}
		query.OPTIONS.ORDER = options.ORDER;
	}

	return { valid: true, query };
}










async function processFacilitiesDataset(jobId: string, zipBuffer: Buffer, datadir: string): Promise<void> {
	const jobs = await readJobs(datadir);
	const job = jobs[jobId];

	try {
		let zip: JSZip;
		try {
			zip = await JSZip.loadAsync(zipBuffer);
		} catch {
			job.status = "failed";
			job.message = "Data is not in a valid zip format";
			await writeJobs(datadir, jobs);
			return;
		}

		// Check for index.htm
		if (!zip.files["index.htm"]) {
			job.status = "failed";
			job.message = "Missing index.htm file";
			await writeJobs(datadir, jobs);
			return;
		}

		let indexContent: string;
		try {
			indexContent = await zip.file("index.htm")!.async("string");
		} catch {
			job.status = "failed";
			job.message = "index.htm could not be parsed";
			await writeJobs(datadir, jobs);
			return;
		}

		let indexDoc: any;
		try {
			indexDoc = parse5.parse(indexContent);
		} catch {
			job.status = "failed";
			job.message = "index.htm could not be parsed";
			await writeJobs(datadir, jobs);
			return;
		}

		// Find buildings table
		const buildingTable = findTableByClassWithRequiredCells(indexDoc, "views-table", [
			"views-field-title",
			"views-field-field-building-code",
			"views-field-field-building-address",
		]);
		if (!buildingTable) {
			job.status = "failed";
			job.message = "No building table found in index.htm";
			await writeJobs(datadir, jobs);
			return;
		}

		// Extract buildings from index
		const buildings: {
			shortname: string;
			fullname: string;
			address: string;
			link: string;
		}[] = [];

		const rows = findElementsByTagName(buildingTable, "tr");
		for (const row of rows) {
			const title = findCellByClass(row, "views-field-title");
			const code = findCellByClass(row, "views-field-field-building-code");
			const addr = findCellByClass(row, "views-field-field-building-address");

			if (!title || !code || !addr) continue;

			const link = findElementByTagName(title, "a");
			if (!link) continue;

			const fullname = getTextContent(link);
			const shortname = getTextContent(code);
			const address = getTextContent(addr);
			const href = getAttributeValue(link, "href");

			if (fullname && shortname && address && href) {
				buildings.push({
					shortname,
					fullname,
					address,
					link: href,
				});
			}
		}

		const data = await readData(datadir);
		const stats = {
			buildings_added: 0,
			buildings_modified: 0,
			rooms_added: 0,
			rooms_modified: 0,
		};

		// Fetch geo coordinates and load buildings + rooms
		for (const buildingInfo of buildings) {
			// Get geolocation
			const geoUrl = `http://cs310.students.cs.ubc.ca:11316/api/v1/project_team121/${encodeURIComponent(buildingInfo.address)}`;
			let lat: number | undefined;
			let lon: number | undefined;

			try {
				const response = await fetch(geoUrl);
				if (response.ok) {
					const geoData = await response.json();
					if (geoData.lat !== undefined && geoData.lon !== undefined) {
						lat = geoData.lat;
						lon = geoData.lon;
					}
				}
			} catch {
				// Skip building if geolocation fails
				continue;
			}

			if (typeof lat !== "number" || !Number.isFinite(lat) || typeof lon !== "number" || !Number.isFinite(lon)) {
				continue;
			}

			const buildingFields = validateBuildingInput({
				name: buildingInfo.fullname,
				address: buildingInfo.address,
				lat,
				lon,
			});
			if (Object.keys(buildingFields).length > 0) {
				continue;
			}

			// Create or update building
			const buildingId = buildingInfo.shortname;
			if (!data.buildings[buildingId]) {
				data.buildings[buildingId] = {
					id: buildingId,
					name: buildingInfo.fullname,
					address: buildingInfo.address,
					lat,
					lon,
					rooms: {},
				};
				stats.buildings_added++;
			} else {
				const existing = data.buildings[buildingId];
				let buildingModified = false;
				if (
					existing.name !== buildingInfo.fullname ||
					existing.address !== buildingInfo.address ||
					existing.lat !== lat ||
					existing.lon !== lon
				) {
					existing.name = buildingInfo.fullname;
					existing.address = buildingInfo.address;
					existing.lat = lat;
					existing.lon = lon;
					buildingModified = true;
				}
				if (buildingModified) {
					stats.buildings_modified++;
				}
			}

			// Extract rooms from linked file
			if (buildingInfo.link) {
				const filePath = normalizeZipPath(buildingInfo.link);
				if (zip.files[filePath]) {
					try {
						const roomContent = await zip.file(filePath)!.async("string");
						const roomDoc = parse5.parse(roomContent);
						const roomTable = findTableByClassWithRequiredCells(roomDoc, "views-table", [
							"views-field-field-room-number",
							"views-field-field-room-capacity",
							"views-field-field-room-furniture",
							"views-field-field-room-type",
							"views-field-nothing",
						]);

						if (roomTable) {
							const roomRows = findElementsByTagName(roomTable, "tr");
							for (const roomRow of roomRows) {
								const numberCell = findCellByClass(roomRow, "views-field-field-room-number");
								const seatsCell = findCellByClass(roomRow, "views-field-field-room-capacity");
								const furnitureCell = findCellByClass(roomRow, "views-field-field-room-furniture");
								const typeCell = findCellByClass(roomRow, "views-field-field-room-type");
								const hrefCell = findCellByClass(roomRow, "views-field-nothing");

								if (!numberCell || !seatsCell || !furnitureCell || !typeCell || !hrefCell) continue;

								const numberLink = findElementByTagName(numberCell, "a");
								if (!numberLink) continue;
								const number = getTextContent(numberLink);
								const seats = Number(getTextContent(seatsCell));
								const furniture = getTextContent(furnitureCell);
								const type = getTextContent(typeCell);
								const hrefLink = findElementByTagName(hrefCell, "a");
								if (!hrefLink) continue;
								const href = getAttributeValue(hrefLink, "href");

								const roomInput = {
									building: buildingId,
									number,
									type,
									furniture,
									href,
									seats,
								};

								if (number && href && Object.keys(validateRoomInput(roomInput, buildingId)).length === 0) {
									const roomId = `${buildingId}_${number}`;
									const existingRoom = data.buildings[buildingId].rooms[roomId];

									if (!existingRoom) {
										data.buildings[buildingId].rooms[roomId] = {
											id: roomId,
											building: buildingId,
											number,
											type,
											furniture,
											href,
											seats,
										};
										stats.rooms_added++;
									} else if (
										existingRoom.number !== number ||
										existingRoom.type !== type ||
										existingRoom.furniture !== furniture ||
										existingRoom.href !== href ||
										existingRoom.seats !== seats
									) {
										existingRoom.number = number;
										existingRoom.type = type;
										existingRoom.furniture = furniture;
										existingRoom.href = href;
										existingRoom.seats = seats;
										stats.rooms_modified++;
									}
								}
							}
						}
					} catch {
						// Skip room extraction for this building
					}
				}
			}
		}

		await writeData(datadir, data);

		job.status = "completed";
		job.message = "Dataset processing complete";
		job.stats = stats;
		await writeJobs(datadir, jobs);
	} catch (error) {
		job.status = "failed";
		job.message = "Dataset processing failed";
		await writeJobs(datadir, jobs);
	}
}

// HTML parsing helpers
function normalizeZipPath(link: string): string {
	const trimmed = link.trim();
	let normalized = trimmed;

	try {
		normalized = new URL(trimmed).pathname;
	} catch {
		// Link is a relative path; continue with normalization.
	}

	normalized = normalized.replace(/^\/+/, "").replace(/^\.\//, "");

	try {
		return decodeURIComponent(normalized);
	} catch {
		return normalized;
	}
}

function findTableByClass(node: any, className: string): any {
	if (node.nodeName === "table" && hasClass(node, className)) {
		return node;
	}
	if (node.childNodes) {
		for (const child of node.childNodes) {
			const found = findTableByClass(child, className);
			if (found) return found;
		}
	}
	return null;
}

function findTableByClassWithRequiredCells(node: any, className: string, requiredCellClasses: string[]): any {
	const tables = findElementsByTagName(node, "table");
	for (const table of tables) {
		if (!hasClass(table, className)) {
			continue;
		}

		const hasAllRequired = requiredCellClasses.every((cellClass) => findCellByClass(table, cellClass) !== null);
		if (hasAllRequired) {
			return table;
		}
	}

	return null;
}

function findElementsByTagName(node: any, tagName: string): any[] {
	const results: any[] = [];
	if (node.nodeName === tagName) {
		results.push(node);
	}
	if (node.childNodes) {
		for (const child of node.childNodes) {
			results.push(...findElementsByTagName(child, tagName));
		}
	}
	return results;
}

function findElementByTagName(node: any, tagName: string): any {
	if (node.nodeName === tagName) {
		return node;
	}
	if (node.childNodes) {
		for (const child of node.childNodes) {
			const found = findElementByTagName(child, tagName);
			if (found) return found;
		}
	}
	return null;
}

function findCellByClass(row: any, className: string): any {
	const cells = findElementsByTagName(row, "td");
	for (const cell of cells) {
		if (hasClass(cell, className)) {
			return cell;
		}
	}
	return null;
}

function hasClass(node: any, className: string): boolean {
	if (!node.attrs) return false;
	const classAttr = node.attrs.find((attr: any) => attr.name === "class");
	if (!classAttr) return false;
	const classes = classAttr.value.split(/\s+/).filter((c: string) => c.length > 0);
	for (const cls of classes) {
		if (cls === className) {
			return true;
		}
		if (cls.replace(/MAUD/g, "nit") === className) {
			return true;
		}
		if (cls.replace(/MAUD/g, "not") === className) {
			return true;
		}
	}
	return false;
}

function getTextContent(node: any): string {
	if (node.nodeName === "#text") {
		return typeof node.value === "string" ? node.value : "";
	}

	const parts: string[] = [];
	if (node.childNodes) {
		for (const child of node.childNodes) {
			const childText = getTextContent(child);
			if (childText) {
				parts.push(childText);
			}
		}
	}

	return parts.join(" ").replace(/\s+/g, " ").trim();
}

function getAttributeValue(node: any, attrName: string): string {
	if (!node.attrs) return "";
	const attr = node.attrs.find((a: any) => a.name === attrName);
	return attr ? attr.value : "";
}

function compareValues(left: string | number, right: string | number): number {
	if (left < right) {
		return -1;
	}
	if (left > right) {
		return 1;
	}
	return 0;
}

function toBuildingResponse(building: BuildingData): Record<string, unknown> {
	return {
		id: building.id,
		name: building.name,
		address: building.address,
		lat: building.lat,
		lon: building.lon,
		links: {
			self: `/api/v2/buildings/${building.id}`,
			rooms: `/api/v2/buildings/${building.id}/rooms`,
		},
	};
}

function toRoomResponse(room: RoomData): Record<string, unknown> {
	return {
		id: room.id,
		building: room.building,
		number: room.number,
		type: room.type,
		furniture: room.furniture,
		href: room.href,
		seats: room.seats,
		links: {
			self: `/api/v2/buildings/${room.building}/rooms/${room.id}`,
			building: `/api/v2/buildings/${room.building}`,
		},
	};
}

function validateBuildingInput(input: unknown): Record<string, string> {
	const fields: Record<string, string> = {};
	const body = isPlainObject(input) ? input : {};

	if (body.name === undefined) {
		fields.name = "required but missing";
	} else if (typeof body.name !== "string") {
		fields.name = "expected a string";
	}

	if (body.address === undefined) {
		fields.address = "required but missing";
	} else if (typeof body.address !== "string") {
		fields.address = "expected a string";
	}

	if (body.lat === undefined) {
		fields.lat = "required but missing";
	} else if (typeof body.lat !== "number" || !Number.isFinite(body.lat)) {
		fields.lat = "expected a number";
	}

	if (body.lon === undefined) {
		fields.lon = "required but missing";
	} else if (typeof body.lon !== "number" || !Number.isFinite(body.lon)) {
		fields.lon = "expected a number";
	}

	return fields;
}

function validateRoomInput(input: unknown, buildingId: string): Record<string, string> {
	const fields: Record<string, string> = {};
	const body = isPlainObject(input) ? input : {};

	if (body.building === undefined) {
		fields.building = "required but missing";
	} else if (typeof body.building !== "string") {
		fields.building = "expected a string";
	} else if (body.building !== buildingId) {
		fields.building = "must match parent building in path";
	}

	if (body.number === undefined) {
		fields.number = "required but missing";
	} else if (typeof body.number !== "string") {
		fields.number = "expected a string";
	}

	if (body.type === undefined) {
		fields.type = "required but missing";
	} else if (typeof body.type !== "string") {
		fields.type = "expected a string";
	}

	if (body.furniture === undefined) {
		fields.furniture = "required but missing";
	} else if (typeof body.furniture !== "string") {
		fields.furniture = "expected a string";
	}

	if (body.href === undefined) {
		fields.href = "required but missing";
	} else if (typeof body.href !== "string") {
		fields.href = "expected a string";
	}

	if (body.seats === undefined) {
		fields.seats = "required but missing";
	} else if (typeof body.seats !== "number" || !Number.isInteger(body.seats) || body.seats < 0) {
		fields.seats = "expected a number >= 0";
	}

	return fields;
}

function applyFilters(sections: SectionData[], courseData: CourseData, filter: QueryFilter): SectionData[] {
	if (Object.keys(filter).length === 0) {
		return sections;
	}

	return sections.filter((section) => evaluateFilter(section, courseData, filter));
}

function evaluateFilter(section: SectionData, courseData: CourseData, filter: QueryFilter): boolean {
	if (!filter || typeof filter !== "object") {
		return true;
	}

	if ("AND" in filter) {
		const filters = filter.AND;
		if (!Array.isArray(filters)) return false;
		return filters.every((f) => evaluateFilter(section, courseData, f));
	}

	if ("OR" in filter) {
		const filters = filter.OR;
		if (!Array.isArray(filters)) return false;
		return filters.some((f) => evaluateFilter(section, courseData, f));
	}

	if ("NOT" in filter) {
		return !evaluateFilter(section, courseData, filter.NOT);
	}

	for (const [op, condition] of Object.entries(filter)) {
		if (!condition || typeof condition !== "object") continue;

		for (const [key, value] of Object.entries(condition)) {
			const fieldValue = (section as any)[key] ?? (courseData as any)[key];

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

/**
 * Initializes the application.
 */
export async function createApp(config: AppConfig): Promise<Application> {
	const app = express();

	const { datadir } = config;

	// Ensure the data directory exists
	await fs.mkdir(datadir, { recursive: true });

	// Configure multer to store file contents in memory
	const upload = multer({ storage: multer.memoryStorage() });

	// Make files in ../frontend/public accessible at http://localhost:<port>/
	app.use(express.static("frontend/public"));

	// Register middleware to parse request before passing them to request handlers
	// Note: JSON parser must be place before raw parser because of wildcard matching done by raw parser below
	app.use(express.json());
	app.use(express.raw({ type: "application/*", limit: "10mb" }));
	app.use(cors());

	(app as any).post("/api/v2/datasets", upload.single("archive"), async (req: Request, res: Response) => {
		try {
			const rawKind = (req.body as any)?.kind;
			const file = req.file;

			const fields: any = {};

			if (rawKind === undefined) {
				fields.kind = "required but missing";
			} else if (typeof rawKind !== "string" || (rawKind !== "course_offerings" && rawKind !== "facilities")) {
				fields.kind = "expected to be course_offerings or facilities";
			}

			if (!file) {
				fields.archive = "required but missing";
			} else if (file.size === 0) {
				fields.archive = "expected non-empty file";
			}

			if (Object.keys(fields).length > 0) {
				return res.status(UNPROCESSABLE_ENTITY).json({
					error: "Validation failed",
					fields,
				});
			}
			const kind = rawKind as "course_offerings" | "facilities";

			const jobId = generateId();
			const jobs = await readJobs(datadir);

			jobs[jobId] = {
				id: jobId,
				status: "processing",
				kind,
				message: "Dataset accepted for processing",
			};

			await writeJobs(datadir, jobs);

			if (kind === "course_offerings") {
				processDataset(jobId, file!.buffer, datadir).catch(() => {});
			} else {
				processFacilitiesDataset(jobId, file!.buffer, datadir).catch(() => {});
			}

			res.status(ACCEPTED).json({
				id: jobId,
				status: "processing",
				kind,
				message: "Dataset accepted for processing",
			});
		} catch (error) {
			res.status(UNPROCESSABLE_ENTITY).json({
				error: "Validation failed",
				message: "Failed to process upload",
			});
		}
	});

	(app as any).get("/api/v2/datasets/:id", async (req: Request, res: Response) => {
		const { id } = req.params;
		const jobs = await readJobs(datadir);

		if (!jobs[id]) {
			return res.status(NOT_FOUND).json({
				error: "Not found",
				message: `Dataset job '${id}' not found`,
			});
		}

		const job = jobs[id];
		const response: any = {
			id: job.id,
			status: job.status,
			kind: job.kind,
			message: job.message,
		};

		if (job.stats) {
			response.stats = job.stats;
		}

		res.status(OK).json(response);
	});

	(app as any).post("/api/v1/datasets", upload.single("archive"), async (req: Request, res: Response) => {
		try {
			const kind = (req.body as any)?.kind;
			const file = req.file;

			const fields: any = {};

			if (!kind) {
				fields.kind = "required but missing";
			} else if (kind !== "course_offerings") {
				fields.kind = "expected to be course_offerings";
			}

			if (!file) {
				fields.archive = "required but missing";
			} else if (file.size === 0) {
				fields.archive = "expected non-empty file";
			}

			if (Object.keys(fields).length > 0) {
				return res.status(UNPROCESSABLE_ENTITY).json({
					error: "Validation failed",
					fields,
				});
			}

			const jobId = generateId();
			const jobs = await readJobs(datadir);

			jobs[jobId] = {
				id: jobId,
				status: "processing",
				kind: "course_offerings",
				message: "Dataset accepted for processing",
			};

			await writeJobs(datadir, jobs);

			processDataset(jobId, file!.buffer, datadir).catch(() => {});

			res.status(ACCEPTED).json({
				id: jobId,
				status: "processing",
				kind: "course_offerings",
				message: "Dataset accepted for processing",
			});
		} catch (error) {
			res.status(UNPROCESSABLE_ENTITY).json({
				error: "Validation failed",
				message: "Failed to process upload",
			});
		}
	});

	(app as any).get("/api/v1/datasets/:id", async (req: Request, res: Response) => {
		const { id } = req.params;
		const jobs = await readJobs(datadir);

		if (!jobs[id]) {
			return res.status(NOT_FOUND).json({
				error: "Not found",
				message: `Dataset job '${id}' not found`,
			});
		}

		const job = jobs[id];
		const response: any = {
			id: job.id,
			status: job.status,
			kind: job.kind,
			message: job.message,
		};

		if (job.stats) {
			response.stats = job.stats;
		}

		res.status(OK).json(response);
	});

	const searchRepository = createSearchRepository(datadir);
	const searchService = createSearchService(searchRepository);
	const searchController = createSearchController(searchService);
	(app as any).post("/api/v2/search", validateV2SearchRequest, searchController.handleSearch);

	(app as any).post("/api/v1/search", async (req: Request, res: Response) => {
		try {
			const body = req.body;

			const fields: any = {};

			if (!body || typeof body !== "object" || Array.isArray(body)) {
				return res.status(UNPROCESSABLE_ENTITY).json({
					error: "Validation failed",
					fields: {
						kind: "required but missing",
						query: "required but missing",
					},
				});
			}

			const kind = body.kind;
			if (!kind) {
				fields.kind = "required but missing";
			} else if (kind !== "course_offerings") {
				fields.kind = "expected to be course_offerings";
			}

			const queryObj = body.query;
			if (queryObj === undefined) {
				fields.query = "required but missing";
			} else if (!queryObj || typeof queryObj !== "object" || Array.isArray(queryObj)) {
				fields.query = "expected an object";
			}

			if (Object.keys(fields).length > 0) {
				return res.status(UNPROCESSABLE_ENTITY).json({
					error: "Validation failed",
					fields,
				});
			}

			const parseResult = parseQuery(queryObj);

			if (!parseResult.valid) {
				return res.status(BAD_REQUEST).json({
					error: "Invalid query",
					message: parseResult.error,
				});
			}

			const query = parseResult.query!;
			const data = await readData(datadir);

			const results: any[] = [];
			const maxResults = 100000;

			for (const courseId of Object.keys(data.courses).sort()) {
				const course = data.courses[courseId];
				const sectionsArray = Object.values(course.sections).sort((a, b) => a.id.localeCompare(b.id));

				for (const section of sectionsArray) {
					if (applyFilters([section], course, query.WHERE).length > 0) {
						const result: any = {};

						for (const col of query.OPTIONS.COLUMNS) {
							if (col === "title" || col === "dept" || col === "code") {
								result[col] = (course as any)[col];
							} else {
								result[col] = (section as any)[col];
							}
						}

						results.push(result);

						if (results.length > maxResults) {
							return res.status(PAYLOAD_TOO_LARGE).json({
								error: "Too many results",
								message: "Query would return more than 100000 results",
								limit: 100000,
							});
						}
					}
				}
			}

			if (query.OPTIONS.ORDER) {
				const orderKey = query.OPTIONS.ORDER;
				results.sort((a, b) => {
					const aVal = a[orderKey];
					const bVal = b[orderKey];

					if (typeof aVal === "string" && typeof bVal === "string") {
						return aVal.localeCompare(bVal);
					}
					if (typeof aVal === "number" && typeof bVal === "number") {
						return aVal - bVal;
					}

					return 0;
				});
			}

			res.status(OK).json(results);
		} catch (error) {
			res.status(BAD_REQUEST).json({
				error: "Invalid query",
				message: "Failed to process query",
			});
		}
	});

	(app as any).get("/api/v1/courses", async (req: Request, res: Response) => {
		let limit = 100;
		let offset = 0;
		const params: Record<string, string> = {};

		const limitParse = parseQueryInteger(req.query.limit);
		if (!limitParse.ok) {
			params.limit = "expected an integer between 1 and 5000";
		} else if (limitParse.value !== undefined) {
			if (limitParse.value < 1 || limitParse.value > 5000) {
				params.limit = "expected an integer between 1 and 5000";
			} else {
				limit = limitParse.value;
			}
		}

		const offsetParse = parseQueryInteger(req.query.offset);
		if (!offsetParse.ok) {
			params.offset = "expected an integer >= 0";
		} else if (offsetParse.value !== undefined) {
			if (offsetParse.value < 0) {
				params.offset = "expected an integer >= 0";
			} else {
				offset = offsetParse.value;
			}
		}

		if (Object.keys(params).length > 0) {
			return res.status(BAD_REQUEST).json({
				error: "Invalid request parameters",
				params,
			});
		}

		const data = await readData(datadir);
		const courses = Object.values(data.courses)
			.sort((a, b) => a.id.localeCompare(b.id))
			.slice(offset, offset + limit)
			.map((course) => ({
				id: course.id,
				title: course.title,
				dept: course.dept,
				code: course.code,
				links: {
					self: `/api/v1/courses/${course.id}`,
					sections: `/api/v1/courses/${course.id}/sections`,
				},
			}));

		res.status(OK).json({
			total: Object.values(data.courses).length,
			limit,
			offset,
			items: courses,
		});
	});

	(app as any).get("/api/v1/courses/:course", async (req: Request, res: Response) => {
		const { course } = req.params;
		const data = await readData(datadir);

		if (!data.courses[course]) {
			return res.status(NOT_FOUND).json({
				error: "Not found",
				message: `no course with id '${course}'`,
			});
		}

		const courseData = data.courses[course];
		res.status(OK).json({
			id: courseData.id,
			title: courseData.title,
			dept: courseData.dept,
			code: courseData.code,
			links: {
				self: `/api/v1/courses/${course}`,
				sections: `/api/v1/courses/${course}/sections`,
			},
		});
	});

	(app as any).put("/api/v1/courses/:course", async (req: Request, res: Response) => {
		const { course } = req.params;
		const input = req.body;

		const fields: any = {};
		if (input.title === undefined) {
			fields.title = "required but missing";
		} else if (typeof input.title !== "string") {
			fields.title = "expected a string";
		}
		if (input.dept === undefined) {
			fields.dept = "required but missing";
		} else if (typeof input.dept !== "string") {
			fields.dept = "expected a string";
		}
		if (input.code === undefined) {
			fields.code = "required but missing";
		} else if (typeof input.code !== "string") {
			fields.code = "expected a string";
		}

		if (Object.keys(fields).length > 0) {
			return res.status(UNPROCESSABLE_ENTITY).json({
				error: "Validation failed",
				fields,
			});
		}

		const data = await readData(datadir);
		const existing = data.courses[course];

		data.courses[course] = {
			id: course,
			title: input.title,
			dept: input.dept,
			code: input.code,
			sections: existing ? existing.sections : {},
		};

		await writeData(datadir, data);

		const response = {
			id: course,
			title: input.title,
			dept: input.dept,
			code: input.code,
			links: {
				self: `/api/v1/courses/${course}`,
				sections: `/api/v1/courses/${course}/sections`,
			},
		};

		if (existing) {
			res.status(NO_CONTENT).send();
		} else {
			res.status(CREATED).json(response);
		}
	});

	(app as any).delete("/api/v1/courses/:course", async (req: Request, res: Response) => {
		const { course } = req.params;
		const data = await readData(datadir);

		if (!data.courses[course]) {
			return res.status(NOT_FOUND).json({
				error: "Not found",
				message: `no course with id '${course}'`,
			});
		}

		const courseData = data.courses[course];
		const sectionCount = Object.keys(courseData.sections).length;

		delete data.courses[course];
		await writeData(datadir, data);

		res.status(OK).json({
			id: courseData.id,
			title: courseData.title,
			dept: courseData.dept,
			code: courseData.code,
			sections: sectionCount,
		});
	});

	(app as any).get("/api/v1/courses/:course/sections", async (req: Request, res: Response) => {
		const { course } = req.params;
		let limit = 100;
		let offset = 0;
		const params: Record<string, string> = {};

		const limitParse = parseQueryInteger(req.query.limit);
		if (!limitParse.ok) {
			params.limit = "expected an integer between 1 and 5000";
		} else if (limitParse.value !== undefined) {
			if (limitParse.value < 1 || limitParse.value > 5000) {
				params.limit = "expected an integer between 1 and 5000";
			} else {
				limit = limitParse.value;
			}
		}

		const offsetParse = parseQueryInteger(req.query.offset);
		if (!offsetParse.ok) {
			params.offset = "expected an integer >= 0";
		} else if (offsetParse.value !== undefined) {
			if (offsetParse.value < 0) {
				params.offset = "expected an integer >= 0";
			} else {
				offset = offsetParse.value;
			}
		}

		if (Object.keys(params).length > 0) {
			return res.status(BAD_REQUEST).json({
				error: "Invalid request parameters",
				params,
			});
		}

		const data = await readData(datadir);

		if (!data.courses[course]) {
			return res.status(NOT_FOUND).json({
				error: "Not found",
				message: `no course with id '${course}'`,
			});
		}

		const courseData = data.courses[course];
		const sections = Object.values(courseData.sections)
			.sort((a, b) => a.id.localeCompare(b.id))
			.slice(offset, offset + limit)
			.map((section) => ({
				id: section.id,
				instructor: section.instructor,
				year: section.year,
				avg: section.avg,
				pass: section.pass,
				fail: section.fail,
				audit: section.audit,
				links: {
					self: `/api/v1/courses/${course}/sections/${section.id}`,
					course: `/api/v1/courses/${course}`,
				},
			}));

		res.status(OK).json({
			total: Object.values(courseData.sections).length,
			limit,
			offset,
			items: sections,
		});
	});

	(app as any).get("/api/v1/courses/:course/sections/:section", async (req: Request, res: Response) => {
		const { course, section } = req.params;
		const data = await readData(datadir);

		if (!data.courses[course]) {
			return res.status(NOT_FOUND).json({
				error: "Not found",
				message: `no course with id '${course}'`,
			});
		}

		if (!data.courses[course].sections[section]) {
			return res.status(NOT_FOUND).json({
				error: "Not found",
				message: `no section with id '${section}'`,
			});
		}

		const sectionData = data.courses[course].sections[section];

		res.status(OK).json({
			id: sectionData.id,
			instructor: sectionData.instructor,
			year: sectionData.year,
			avg: sectionData.avg,
			pass: sectionData.pass,
			fail: sectionData.fail,
			audit: sectionData.audit,
			links: {
				self: `/api/v1/courses/${course}/sections/${section}`,
				course: `/api/v1/courses/${course}`,
			},
		});
	});

	(app as any).put("/api/v1/courses/:course/sections/:section", async (req: Request, res: Response) => {
		const { course, section } = req.params;

		// Check course existence FIRST (404 takes priority over validation errors)
		const data = await readData(datadir);

		if (!data.courses[course]) {
			return res.status(NOT_FOUND).json({
				error: "Not found",
				message: `no course with id '${course}'`,
			});
		}

		const input = req.body;

		const fields: any = {};
		if (input.instructor === undefined) {
			fields.instructor = "required but missing";
		} else if (typeof input.instructor !== "string") {
			fields.instructor = "expected a string";
		}
		if (input.year === undefined) {
			fields.year = "required but missing";
		} else if (
			typeof input.year !== "number" ||
			!Number.isInteger(input.year) ||
			input.year < 1900 ||
			input.year > 2099
		) {
			fields.year = "expected a number between 1900 and 2099";
		}
		if (input.avg === undefined) {
			fields.avg = "required but missing";
		} else if (typeof input.avg !== "number" || input.avg < 0 || input.avg > 100) {
			fields.avg = "expected a number between 0 and 100";
		}
		if (input.pass === undefined) {
			fields.pass = "required but missing";
		} else if (typeof input.pass !== "number" || !Number.isInteger(input.pass) || input.pass < 0) {
			fields.pass = "expected a number >= 0";
		}
		if (input.fail === undefined) {
			fields.fail = "required but missing";
		} else if (typeof input.fail !== "number" || !Number.isInteger(input.fail) || input.fail < 0) {
			fields.fail = "expected a number >= 0";
		}
		if (input.audit === undefined) {
			fields.audit = "required but missing";
		} else if (typeof input.audit !== "number" || !Number.isInteger(input.audit) || input.audit < 0) {
			fields.audit = "expected a number >= 0";
		}

		if (Object.keys(fields).length > 0) {
			return res.status(UNPROCESSABLE_ENTITY).json({
				error: "Validation failed",
				fields,
			});
		}

		const existing = data.courses[course].sections[section];

		data.courses[course].sections[section] = {
			id: section,
			instructor: input.instructor,
			year: input.year,
			avg: input.avg,
			pass: input.pass,
			fail: input.fail,
			audit: input.audit,
		};

		await writeData(datadir, data);

		const response = {
			id: section,
			instructor: input.instructor,
			year: input.year,
			avg: input.avg,
			pass: input.pass,
			fail: input.fail,
			audit: input.audit,
			links: {
				self: `/api/v1/courses/${course}/sections/${section}`,
				course: `/api/v1/courses/${course}`,
			},
		};

		if (existing) {
			res.status(NO_CONTENT).send();
		} else {
			res.status(CREATED).json(response);
		}
	});

	(app as any).delete("/api/v1/courses/:course/sections/:section", async (req: Request, res: Response) => {
		const { course, section } = req.params;
		const data = await readData(datadir);

		if (!data.courses[course]) {
			return res.status(NOT_FOUND).json({
				error: "Not found",
				message: `Course '${course}' not found`,
			});
		}

		if (!data.courses[course].sections[section]) {
			return res.status(NOT_FOUND).json({
				error: "Not found",
				message: `Section '${section}' not found`,
			});
		}

		const sectionData = data.courses[course].sections[section];
		delete data.courses[course].sections[section];
		await writeData(datadir, data);

		res.status(OK).json({
			id: sectionData.id,
			instructor: sectionData.instructor,
			year: sectionData.year,
			avg: sectionData.avg,
			pass: sectionData.pass,
			fail: sectionData.fail,
			audit: sectionData.audit,
		});
	});

	(app as any).get("/api/v2/buildings", async (req: Request, res: Response) => {
		let limit = 100;
		let offset = 0;
		const params: Record<string, string> = {};

		const limitParse = parseQueryInteger(req.query.limit);
		if (!limitParse.ok) {
			params.limit = "expected an integer between 1 and 5000";
		} else if (limitParse.value !== undefined) {
			if (limitParse.value < 1 || limitParse.value > 5000) {
				params.limit = "expected an integer between 1 and 5000";
			} else {
				limit = limitParse.value;
			}
		}

		const offsetParse = parseQueryInteger(req.query.offset);
		if (!offsetParse.ok) {
			params.offset = "expected an integer >= 0";
		} else if (offsetParse.value !== undefined) {
			if (offsetParse.value < 0) {
				params.offset = "expected an integer >= 0";
			} else {
				offset = offsetParse.value;
			}
		}

		if (Object.keys(params).length > 0) {
			return res.status(BAD_REQUEST).json({
				error: "Invalid request parameters",
				params,
			});
		}

		const data = await readData(datadir);
		const buildings = Object.values(data.buildings)
			.sort((a, b) => compareValues(a.id, b.id))
			.slice(offset, offset + limit)
			.map((building) => toBuildingResponse(building));

		res.status(OK).json({
			total: Object.values(data.buildings).length,
			limit,
			offset,
			items: buildings,
		});
	});

	(app as any).get("/api/v2/buildings/:building", async (req: Request, res: Response) => {
		const { building } = req.params;
		const data = await readData(datadir);

		if (!data.buildings[building]) {
			return res.status(NOT_FOUND).json({
				error: "Not found",
				message: `no building with id '${building}'`,
			});
		}

		res.status(OK).json(toBuildingResponse(data.buildings[building]));
	});

	(app as any).put("/api/v2/buildings/:building", async (req: Request, res: Response) => {
		const { building } = req.params;
		const input = isPlainObject(req.body) ? req.body : {};
		const fields = validateBuildingInput(input);

		if (Object.keys(fields).length > 0) {
			return res.status(UNPROCESSABLE_ENTITY).json({
				error: "Validation failed",
				fields,
			});
		}

		const data = await readData(datadir);
		const existing = data.buildings[building];

		data.buildings[building] = {
			id: building,
			name: input.name as string,
			address: input.address as string,
			lat: input.lat as number,
			lon: input.lon as number,
			rooms: existing ? existing.rooms : {},
		};

		await writeData(datadir, data);

		if (existing) {
			return res.status(NO_CONTENT).send();
		}

		res.status(CREATED).json(toBuildingResponse(data.buildings[building]));
	});

	(app as any).delete("/api/v2/buildings/:building", async (req: Request, res: Response) => {
		const { building } = req.params;
		const data = await readData(datadir);

		if (!data.buildings[building]) {
			return res.status(NOT_FOUND).json({
				error: "Not found",
				message: `no building with id '${building}'`,
			});
		}

		const buildingData = data.buildings[building];
		const roomCount = Object.keys(buildingData.rooms).length;
		delete data.buildings[building];
		await writeData(datadir, data);

		res.status(OK).json({
			id: buildingData.id,
			name: buildingData.name,
			address: buildingData.address,
			lat: buildingData.lat,
			lon: buildingData.lon,
			rooms: roomCount,
		});
	});

	(app as any).get("/api/v2/buildings/:building/rooms", async (req: Request, res: Response) => {
		const { building } = req.params;
		let limit = 100;
		let offset = 0;
		const params: Record<string, string> = {};

		const limitParse = parseQueryInteger(req.query.limit);
		if (!limitParse.ok) {
			params.limit = "expected an integer between 1 and 5000";
		} else if (limitParse.value !== undefined) {
			if (limitParse.value < 1 || limitParse.value > 5000) {
				params.limit = "expected an integer between 1 and 5000";
			} else {
				limit = limitParse.value;
			}
		}

		const offsetParse = parseQueryInteger(req.query.offset);
		if (!offsetParse.ok) {
			params.offset = "expected an integer >= 0";
		} else if (offsetParse.value !== undefined) {
			if (offsetParse.value < 0) {
				params.offset = "expected an integer >= 0";
			} else {
				offset = offsetParse.value;
			}
		}

		if (Object.keys(params).length > 0) {
			return res.status(BAD_REQUEST).json({
				error: "Invalid request parameters",
				params,
			});
		}

		const data = await readData(datadir);
		if (!data.buildings[building]) {
			return res.status(NOT_FOUND).json({
				error: "Not found",
				message: `no building with id '${building}'`,
			});
		}

		const buildingData = data.buildings[building];
		const rooms = Object.values(buildingData.rooms)
			.sort((a, b) => compareValues(a.id, b.id))
			.slice(offset, offset + limit)
			.map((room) => toRoomResponse(room));

		res.status(OK).json({
			total: Object.values(buildingData.rooms).length,
			limit,
			offset,
			items: rooms,
		});
	});

	(app as any).get("/api/v2/buildings/:building/rooms/:room", async (req: Request, res: Response) => {
		const { building, room } = req.params;
		const data = await readData(datadir);

		if (!data.buildings[building]) {
			return res.status(NOT_FOUND).json({
				error: "Not found",
				message: `no building with id '${building}'`,
			});
		}

		if (!data.buildings[building].rooms[room]) {
			return res.status(NOT_FOUND).json({
				error: "Not found",
				message: `no room with id '${room}'`,
			});
		}

		res.status(OK).json(toRoomResponse(data.buildings[building].rooms[room]));
	});

	(app as any).put("/api/v2/buildings/:building/rooms/:room", async (req: Request, res: Response) => {
		const { building, room } = req.params;
		const data = await readData(datadir);

		if (!data.buildings[building]) {
			return res.status(NOT_FOUND).json({
				error: "Not found",
				message: `no building with id '${building}'`,
			});
		}

		const input = isPlainObject(req.body) ? req.body : {};
		const fields = validateRoomInput(input, building);

		if (Object.keys(fields).length > 0) {
			return res.status(UNPROCESSABLE_ENTITY).json({
				error: "Validation failed",
				fields,
			});
		}

		const existing = data.buildings[building].rooms[room];
		data.buildings[building].rooms[room] = {
			id: room,
			building,
			number: input.number as string,
			type: input.type as string,
			furniture: input.furniture as string,
			href: input.href as string,
			seats: input.seats as number,
		};

		await writeData(datadir, data);

		if (existing) {
			return res.status(NO_CONTENT).send();
		}

		res.status(CREATED).json(toRoomResponse(data.buildings[building].rooms[room]));
	});

	(app as any).delete("/api/v2/buildings/:building/rooms/:room", async (req: Request, res: Response) => {
		const { building, room } = req.params;
		const data = await readData(datadir);

		if (!data.buildings[building]) {
			return res.status(NOT_FOUND).json({
				error: "Not found",
				message: `no building with id '${building}'`,
			});
		}

		if (!data.buildings[building].rooms[room]) {
			return res.status(NOT_FOUND).json({
				error: "Not found",
				message: `no room with id '${room}'`,
			});
		}

		const roomData = data.buildings[building].rooms[room];
		delete data.buildings[building].rooms[room];
		await writeData(datadir, data);

		res.status(OK).json({
			id: roomData.id,
			building: roomData.building,
			number: roomData.number,
			type: roomData.type,
			furniture: roomData.furniture,
			href: roomData.href,
			seats: roomData.seats,
		});
	});

	// Basic message to verify REST API is available
	// You can see the message by going to http://localhost:<port>/api
	app.get("/api", (_req, res) => {
		res.send("App is running!");
	});

	return app;
}
