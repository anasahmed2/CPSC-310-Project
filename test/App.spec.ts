import fs from "fs/promises";
import path from "path";
import { expect } from "chai";
import request from "supertest";
import { StatusCodes } from "http-status-codes";
import { Application, createApp } from "../src/App";
import JSZip from "jszip";

const { OK, CREATED, NO_CONTENT, NOT_FOUND, BAD_REQUEST, UNPROCESSABLE_ENTITY, ACCEPTED } = StatusCodes;

// Do not change datadir
const datadir = "./data" as const;

async function createTestZip(offerings: any[]): Promise<Buffer> {
	const zip = new JSZip();
	const courseData = {
		result: offerings,
	};
	zip.file("courses/test.json", JSON.stringify(courseData));
	return zip.generateAsync({ type: "nodebuffer" });
}

async function createZipWithoutCoursesDir(offerings: any[]): Promise<Buffer> {
	const zip = new JSZip();
	const courseData = { result: offerings };
	zip.file("data/test.json", JSON.stringify(courseData));
	return zip.generateAsync({ type: "nodebuffer" });
}

async function uploadAndWait(app: Application, zipBuffer: Buffer, waitMs = 500): Promise<string> {
	const uploadRes = await request(app)
		.post("/api/v1/datasets")
		.field("kind", "course_offerings")
		.attach("archive", zipBuffer, "courses.zip");
	const jobId = uploadRes.body.id;
	await new Promise((resolve) => setTimeout(resolve, waitMs));
	return jobId;
}

async function createCourse(app: Application, id: string, title: string, dept: string, code: string): Promise<void> {
	await request(app).put(`/api/v1/courses/${id}`).send({ title, dept, code });
}
async function createSection(
	app: Application,
	courseId: string,
	sectionId: string,
	data: { instructor: string; year: number; avg: number; pass: number; fail: number; audit: number }
): Promise<void> {
	await request(app).put(`/api/v1/courses/${courseId}/sections/${sectionId}`).send(data);
}

async function createBuilding(
	app: Application,
	id: string,
	data: { name: string; address: string; lat: number; lon: number }
): Promise<void> {
	await request(app).put(`/api/v2/buildings/${id}`).send(data);
}

async function createRoom(
	app: Application,
	buildingId: string,
	roomId: string,
	data: { building: string; number: string; type: string; furniture: string; href: string; seats: number }
): Promise<void> {
	await request(app).put(`/api/v2/buildings/${buildingId}/rooms/${roomId}`).send(data);
}

describe("REST API v1", function () {
	let app: Application;

	beforeEach(async () => {
		app = await createApp({ datadir });
	});

	afterEach(async () => {
		await new Promise((resolve) => setTimeout(resolve, 100));

		let retries = 3;
		while (retries > 0) {
			try {
				await fs.rm(datadir, { recursive: true, force: true });
				break;
			} catch (error) {
				retries--;
				if (retries > 0) {
					await new Promise((resolve) => setTimeout(resolve, 100));
				}
			}
		}
	});

	it("GET /api should respond with status OK and text 'App is running!'", async () => {
		const res = await request(app).get("/api");
		expect(res).to.have.property("status", OK);
		expect(res).to.have.property("text", "App is running!");
	});

	describe("POST /api/v1/datasets", function () {
		it("should accept and process a valid dataset upload", async () => {
			const zipBuffer = await createTestZip([
				{
					id: 1,
					Course: "310",
					Title: "Software Engineering",
					Professor: "Smith, John",
					Subject: "cpsc",
					Section: "101",
					Year: "2024",
					Avg: 85.5,
					Pass: 150,
					Fail: 10,
					Audit: 5,
				},
			]);

			const res = await request(app)
				.post("/api/v1/datasets")
				.field("kind", "course_offerings")
				.attach("archive", zipBuffer, "courses.zip");

			expect(res).to.have.property("status", ACCEPTED);
			expect(res.body).to.have.property("id");
			expect(res.body).to.have.property("status", "processing");
			expect(res.body).to.have.property("kind", "course_offerings");
		});

		it("should reject upload without kind field", async () => {
			const zipBuffer = await createTestZip([]);

			const res = await request(app).post("/api/v1/datasets").attach("archive", zipBuffer, "courses.zip");

			expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
		});

		it("should reject upload without archive field", async () => {
			const res = await request(app).post("/api/v1/datasets").field("kind", "course_offerings");

			expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
		});

		it("should reject upload with invalid kind value", async () => {
			const zipBuffer = await createTestZip([]);

			const res = await request(app)
				.post("/api/v1/datasets")
				.field("kind", "invalid_kind")
				.attach("archive", zipBuffer, "courses.zip");

			expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
			expect(res.body).to.have.property("error", "Validation failed");
			expect(res.body.fields).to.have.property("kind");
		});

		it("should parse Year as string from raw data and store as integer", async () => {
			const zipBuffer = await createTestZip([
				{
					id: 99,
					Course: "210",
					Title: "Data Structures",
					Professor: "Doe, Jane",
					Subject: "cpsc",
					Section: "001",
					Year: "2023",
					Avg: 78.0,
					Pass: 120,
					Fail: 8,
					Audit: 2,
				},
			]);

			const jobId = await uploadAndWait(app, zipBuffer);

			const searchRes = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: { EQ: { year: 2023 } },
						OPTIONS: { COLUMNS: ["title", "year"] },
					},
				});

			expect(searchRes).to.have.property("status", OK);
			expect(searchRes.body).to.have.lengthOf(1);
			expect(searchRes.body[0]).to.have.property("year", 2023);
			expect(searchRes.body[0].year).to.be.a("number");
		});

		it("should fail processing when zip has no courses/ directory", async () => {
			const zipBuffer = await createZipWithoutCoursesDir([
				{
					id: 1,
					Course: "310",
					Title: "Software Engineering",
					Professor: "Smith, John",
					Subject: "cpsc",
					Section: "101",
					Year: "2024",
					Avg: 85.5,
					Pass: 150,
					Fail: 10,
					Audit: 5,
				},
			]);

			const jobId = await uploadAndWait(app, zipBuffer);

			const statusRes = await request(app).get(`/api/v1/datasets/${jobId}`);
			expect(statusRes).to.have.property("status", OK);
			expect(statusRes.body).to.have.property("status", "failed");
		});
	});

	describe("GET /api/v1/datasets/{id}", function () {
		it("should return 404 for non-existent dataset", async () => {
			const res = await request(app).get("/api/v1/datasets/nonexistent");

			expect(res).to.have.property("status", NOT_FOUND);
		});

		it("should return dataset status after upload", async () => {
			const zipBuffer = await createTestZip([
				{
					id: 1,
					Course: "310",
					Title: "Software Engineering",
					Professor: "Smith, John",
					Subject: "cpsc",
					Section: "101",
					Year: "2024",
					Avg: 85.5,
					Pass: 150,
					Fail: 10,
					Audit: 5,
				},
			]);

			const uploadRes = await request(app)
				.post("/api/v1/datasets")
				.field("kind", "course_offerings")
				.attach("archive", zipBuffer, "courses.zip");

			const jobId = uploadRes.body.id;

			await new Promise((resolve) => setTimeout(resolve, 500));

			const statusRes = await request(app).get(`/api/v1/datasets/${jobId}`);

			expect(statusRes).to.have.property("status", OK);
			expect(statusRes.body).to.have.property("id", jobId);
			expect(statusRes.body).to.have.property("status");
			expect(["processing", "completed"]).to.include(statusRes.body.status);
		});

		it("should return stats object when processing is completed", async () => {
			const zipBuffer = await createTestZip([
				{
					id: 1,
					Course: "310",
					Title: "Software Engineering",
					Professor: "Smith, John",
					Subject: "cpsc",
					Section: "101",
					Year: "2024",
					Avg: 85.5,
					Pass: 150,
					Fail: 10,
					Audit: 5,
				},
			]);

			const jobId = await uploadAndWait(app, zipBuffer);

			const statusRes = await request(app).get(`/api/v1/datasets/${jobId}`);
			expect(statusRes).to.have.property("status", OK);
			expect(statusRes.body).to.have.property("status", "completed");
			expect(statusRes.body).to.have.property("stats");
			expect(statusRes.body.stats).to.have.property("files_total");
			expect(statusRes.body.stats).to.have.property("files_processed");
			expect(statusRes.body.stats).to.have.property("courses_added");
			expect(statusRes.body.stats).to.have.property("sections_added");
			expect(statusRes.body.stats.files_total).to.equal(1);
			expect(statusRes.body.stats.files_processed).to.equal(1);
			expect(statusRes.body.stats.courses_added).to.equal(1);
			expect(statusRes.body.stats.sections_added).to.equal(1);
		});

		it("should return failed status for non-zip data", async () => {
			const invalidBuffer = Buffer.from("this is not a zip file");

			const uploadRes = await request(app)
				.post("/api/v1/datasets")
				.field("kind", "course_offerings")
				.attach("archive", invalidBuffer, "bad.zip");

			const jobId = uploadRes.body.id;
			await new Promise((resolve) => setTimeout(resolve, 500));

			const statusRes = await request(app).get(`/api/v1/datasets/${jobId}`);
			expect(statusRes).to.have.property("status", OK);
			expect(statusRes.body).to.have.property("status", "failed");
		});
	});

	describe("GET /api/v1/courses", function () {
		it("should return empty list initially", async () => {
			const res = await request(app).get("/api/v1/courses");

			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.property("total", 0);
			expect(res.body.items).to.be.an("array").that.is.empty;
		});

		it("should support pagination with limit and offset", async () => {
			for (let i = 0; i < 5; i++) {
				await request(app)
					.put(`/api/v1/courses/course${i}`)
					.send({
						title: `Course ${i}`,
						dept: `Dept${i}`,
						code: `${i}00`,
					});
			}

			const res1 = await request(app).get("/api/v1/courses?limit=2&offset=0");
			expect(res1.body.items).to.have.lengthOf(2);
			expect(res1.body).to.have.property("total", 5);
			expect(res1.body).to.have.property("limit", 2);
			expect(res1.body).to.have.property("offset", 0);

			const res2 = await request(app).get("/api/v1/courses?limit=2&offset=2");
			expect(res2.body.items).to.have.lengthOf(2);
			expect(res2.body).to.have.property("offset", 2);
		});

		it("should return 400 for invalid pagination params", async () => {
			const res = await request(app).get("/api/v1/courses?limit=invalid");

			expect(res).to.have.property("status", BAD_REQUEST);
			expect(res.body).to.have.property("error", "Invalid request parameters");
		});

		it("should return 400 for limit out of range", async () => {
			const res = await request(app).get("/api/v1/courses?limit=5001");

			expect(res).to.have.property("status", BAD_REQUEST);
		});

		// NEW: default pagination values
		it("should use default pagination values (limit=100, offset=0)", async () => {
			await createCourse(app, "cpsc310", "SE", "CS", "310");

			const res = await request(app).get("/api/v1/courses");
			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.property("limit", 100);
			expect(res.body).to.have.property("offset", 0);
		});

		it("should return 400 for negative offset", async () => {
			const res = await request(app).get("/api/v1/courses?offset=-1");
			expect(res).to.have.property("status", BAD_REQUEST);
		});

		it("should return 400 for limit=0", async () => {
			const res = await request(app).get("/api/v1/courses?limit=0");
			expect(res).to.have.property("status", BAD_REQUEST);
		});
	});

	describe("GET /api/v1/courses/{course}", function () {
		it("should return 404 for non-existent course", async () => {
			const res = await request(app).get("/api/v1/courses/nonexistent");

			expect(res).to.have.property("status", NOT_FOUND);
		});

		it("should retrieve a course after creation", async () => {
			await request(app).put("/api/v1/courses/cpsc310").send({
				title: "Software Engineering",
				dept: "Computer Science",
				code: "310",
			});

			const res = await request(app).get("/api/v1/courses/cpsc310");

			expect(res).to.have.property("status", OK);
			expect(res.body).to.deep.include({
				id: "cpsc310",
				title: "Software Engineering",
				dept: "Computer Science",
				code: "310",
			});
			expect(res.body.links).to.have.property("self");
			expect(res.body.links).to.have.property("sections");
		});

		// NEW: verify correct link URLs
		it("should return correct self and sections link URLs", async () => {
			await createCourse(app, "cpsc310", "Software Engineering", "Computer Science", "310");

			const res = await request(app).get("/api/v1/courses/cpsc310");
			expect(res).to.have.property("status", OK);
			expect(res.body.links).to.have.property("self", "/api/v1/courses/cpsc310");
			expect(res.body.links).to.have.property("sections", "/api/v1/courses/cpsc310/sections");
		});
	});

	describe("PUT /api/v1/courses/{course}", function () {
		it("should create a new course with 201", async () => {
			const res = await request(app).put("/api/v1/courses/cpsc310").send({
				title: "Software Engineering",
				dept: "Computer Science",
				code: "310",
			});

			expect(res).to.have.property("status", CREATED);
			expect(res.body).to.have.property("id", "cpsc310");
		});

		it("should update existing course with 204", async () => {
			await request(app).put("/api/v1/courses/cpsc310").send({
				title: "Software Engineering",
				dept: "Computer Science",
				code: "310",
			});

			const res = await request(app).put("/api/v1/courses/cpsc310").send({
				title: "Updated Title",
				dept: "Updated Dept",
				code: "311",
			});

			expect(res).to.have.property("status", NO_CONTENT);
		});

		it("should validate required fields", async () => {
			const res = await request(app).put("/api/v1/courses/cpsc310").send({
				title: "Software Engineering",
			});

			expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
			expect(res.body).to.have.property("error", "Validation failed");
			expect(res.body.fields).to.have.property("dept");
			expect(res.body.fields).to.have.property("code");
		});

		it("should validate field types", async () => {
			const res = await request(app).put("/api/v1/courses/cpsc310").send({
				title: 123,
				dept: "Computer Science",
				code: "310",
			});

			expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
			expect(res.body.fields).to.have.property("title");
		});

		it("should preserve existing sections when updating a course", async () => {
			await createCourse(app, "cpsc310", "Software Engineering", "Computer Science", "310");
			await createSection(app, "cpsc310", "001", {
				instructor: "Smith, John",
				year: 2024,
				avg: 85.5,
				pass: 150,
				fail: 10,
				audit: 5,
			});

			await request(app).put("/api/v1/courses/cpsc310").send({
				title: "Updated Title",
				dept: "Updated Dept",
				code: "311",
			});

			// Verify section still exists
			const sectionRes = await request(app).get("/api/v1/courses/cpsc310/sections/001");
			expect(sectionRes).to.have.property("status", OK);
			expect(sectionRes.body).to.have.property("instructor", "Smith, John");
		});

		it("should include links in 201 response", async () => {
			const res = await request(app).put("/api/v1/courses/cpsc310").send({
				title: "Software Engineering",
				dept: "Computer Science",
				code: "310",
			});

			expect(res).to.have.property("status", CREATED);
			expect(res.body).to.have.property("links");
			expect(res.body.links).to.have.property("self", "/api/v1/courses/cpsc310");
			expect(res.body.links).to.have.property("sections", "/api/v1/courses/cpsc310/sections");
		});

		it("should return 422 with all fields flagged when body is empty", async () => {
			const res = await request(app).put("/api/v1/courses/cpsc310").send({});

			expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
			expect(res.body).to.have.property("error", "Validation failed");
			expect(res.body.fields).to.have.property("title");
			expect(res.body.fields).to.have.property("dept");
			expect(res.body.fields).to.have.property("code");
		});
	});

	describe("DELETE /api/v1/courses/{course}", function () {
		it("should return 404 when deleting non-existent course", async () => {
			const res = await request(app).delete("/api/v1/courses/nonexistent");

			expect(res).to.have.property("status", NOT_FOUND);
		});

		it("should delete a course and return metadata", async () => {
			await request(app).put("/api/v1/courses/cpsc310").send({
				title: "Software Engineering",
				dept: "Computer Science",
				code: "310",
			});

			const res = await request(app).delete("/api/v1/courses/cpsc310");

			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.property("id", "cpsc310");
			expect(res.body).to.have.property("sections", 0);
		});

		it("should return 404 on GET after course is deleted", async () => {
			await createCourse(app, "cpsc310", "Software Engineering", "Computer Science", "310");
			await request(app).delete("/api/v1/courses/cpsc310");

			const res = await request(app).get("/api/v1/courses/cpsc310");
			expect(res).to.have.property("status", NOT_FOUND);
		});

		it("should remove all sections when course is deleted", async () => {
			await createCourse(app, "cpsc310", "Software Engineering", "Computer Science", "310");
			await createSection(app, "cpsc310", "001", {
				instructor: "Smith, John",
				year: 2024,
				avg: 85.5,
				pass: 150,
				fail: 10,
				audit: 5,
			});

			await request(app).delete("/api/v1/courses/cpsc310");

			const sectionsRes = await request(app).get("/api/v1/courses/cpsc310/sections");
			expect(sectionsRes).to.have.property("status", NOT_FOUND);

			const sectionRes = await request(app).get("/api/v1/courses/cpsc310/sections/001");
			expect(sectionRes).to.have.property("status", NOT_FOUND);
		});
	});

	describe("GET /api/v1/courses/{course}/sections", function () {
		it("should return 404 if course does not exist when listing sections", async () => {
			const res = await request(app).get("/api/v1/courses/nonexistent/sections");

			expect(res).to.have.property("status", NOT_FOUND);
		});

		it("should return empty sections list", async () => {
			await request(app).put("/api/v1/courses/cpsc310").send({
				title: "Software Engineering",
				dept: "Computer Science",
				code: "310",
			});

			const res = await request(app).get("/api/v1/courses/cpsc310/sections");

			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.property("total", 0);
			expect(res.body.items).to.be.an("array").that.is.empty;
		});

		it("should support pagination for sections", async () => {
			await createCourse(app, "cpsc310", "Software Engineering", "Computer Science", "310");

			for (let i = 0; i < 5; i++) {
				await createSection(app, "cpsc310", `00${i}`, {
					instructor: `Prof ${i}`,
					year: 2024,
					avg: 80 + i,
					pass: 100 + i * 10,
					fail: 5,
					audit: 2,
				});
			}

			const res = await request(app).get("/api/v1/courses/cpsc310/sections?limit=2&offset=0");

			expect(res.body.items).to.have.lengthOf(2);
			expect(res.body).to.have.property("total", 5);
			expect(res.body).to.have.property("limit", 2);
			expect(res.body).to.have.property("offset", 0);
		});

		it("should use default pagination values for sections (limit=100, offset=0)", async () => {
			await createCourse(app, "cpsc310", "Software Engineering", "Computer Science", "310");
			await createSection(app, "cpsc310", "001", {
				instructor: "Smith",
				year: 2024,
				avg: 80,
				pass: 100,
				fail: 5,
				audit: 2,
			});

			const res = await request(app).get("/api/v1/courses/cpsc310/sections");
			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.property("limit", 100);
			expect(res.body).to.have.property("offset", 0);
		});

		it("should include links in section items", async () => {
			await createCourse(app, "cpsc310", "Software Engineering", "Computer Science", "310");
			await createSection(app, "cpsc310", "001", {
				instructor: "Smith",
				year: 2024,
				avg: 80,
				pass: 100,
				fail: 5,
				audit: 2,
			});

			const res = await request(app).get("/api/v1/courses/cpsc310/sections");
			expect(res).to.have.property("status", OK);
			expect(res.body.items[0]).to.have.property("links");
			expect(res.body.items[0].links).to.have.property("self", "/api/v1/courses/cpsc310/sections/001");
			expect(res.body.items[0].links).to.have.property("course", "/api/v1/courses/cpsc310");
		});
	});

	describe("GET /api/v1/courses/{course}/sections/{section}", function () {
		it("should return 404 if course does not exist when getting section", async () => {
			const res = await request(app).get("/api/v1/courses/nonexistent/sections/001");

			expect(res).to.have.property("status", NOT_FOUND);
		});

		it("should return 404 if section does not exist when getting section", async () => {
			await request(app).put("/api/v1/courses/cpsc310").send({
				title: "Software Engineering",
				dept: "Computer Science",
				code: "310",
			});

			const res = await request(app).get("/api/v1/courses/cpsc310/sections/nonexistent");

			expect(res).to.have.property("status", NOT_FOUND);
		});

		it("should retrieve section details", async () => {
			await createCourse(app, "cpsc310", "Software Engineering", "Computer Science", "310");
			await createSection(app, "cpsc310", "001", {
				instructor: "Holmes, Reid",
				year: 2021,
				avg: 76.4,
				pass: 167,
				fail: 3,
				audit: 1,
			});

			const res = await request(app).get("/api/v1/courses/cpsc310/sections/001");

			expect(res).to.have.property("status", OK);
			expect(res.body).to.deep.include({
				id: "001",
				instructor: "Holmes, Reid",
				year: 2021,
				avg: 76.4,
				pass: 167,
				fail: 3,
				audit: 1,
			});
		});

		it("should include correct self and course link URLs", async () => {
			await createCourse(app, "cpsc310", "Software Engineering", "Computer Science", "310");
			await createSection(app, "cpsc310", "001", {
				instructor: "Holmes, Reid",
				year: 2021,
				avg: 76.4,
				pass: 167,
				fail: 3,
				audit: 1,
			});

			const res = await request(app).get("/api/v1/courses/cpsc310/sections/001");
			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.property("links");
			expect(res.body.links).to.have.property("self", "/api/v1/courses/cpsc310/sections/001");
			expect(res.body.links).to.have.property("course", "/api/v1/courses/cpsc310");
		});
	});

	describe("PUT /api/v1/courses/{course}/sections/{section}", function () {
		it("should return 404 if course does not exist when creating section", async () => {
			const res = await request(app).put("/api/v1/courses/nonexistent/sections/001").send({
				instructor: "Smith, John",
				year: 2024,
				avg: 85.5,
				pass: 150,
				fail: 10,
				audit: 5,
			});

			expect(res).to.have.property("status", NOT_FOUND);
		});

		it("should create a new section with 201", async () => {
			await request(app).put("/api/v1/courses/cpsc310").send({
				title: "Software Engineering",
				dept: "Computer Science",
				code: "310",
			});

			const res = await request(app).put("/api/v1/courses/cpsc310/sections/001").send({
				instructor: "Smith, John",
				year: 2024,
				avg: 85.5,
				pass: 150,
				fail: 10,
				audit: 5,
			});

			expect(res).to.have.property("status", CREATED);
			expect(res.body).to.have.property("id", "001");
		});

		it("should update existing section with 204", async () => {
			await request(app).put("/api/v1/courses/cpsc310").send({
				title: "Software Engineering",
				dept: "Computer Science",
				code: "310",
			});

			await request(app).put("/api/v1/courses/cpsc310/sections/001").send({
				instructor: "Smith, John",
				year: 2024,
				avg: 85.5,
				pass: 150,
				fail: 10,
				audit: 5,
			});

			const res = await request(app).put("/api/v1/courses/cpsc310/sections/001").send({
				instructor: "Updated, Professor",
				year: 2025,
				avg: 90.0,
				pass: 160,
				fail: 5,
				audit: 3,
			});

			expect(res).to.have.property("status", NO_CONTENT);
		});

		it("should validate required fields for section", async () => {
			await request(app).put("/api/v1/courses/cpsc310").send({
				title: "Software Engineering",
				dept: "Computer Science",
				code: "310",
			});

			const res = await request(app).put("/api/v1/courses/cpsc310/sections/001").send({
				instructor: "Smith, John",
			});

			expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
			expect(res.body.fields).to.have.property("year");
		});

		it("should validate year range (1900-2099)", async () => {
			await request(app).put("/api/v1/courses/cpsc310").send({
				title: "Software Engineering",
				dept: "Computer Science",
				code: "310",
			});

			const res = await request(app).put("/api/v1/courses/cpsc310/sections/001").send({
				instructor: "Smith, John",
				year: 1800,
				avg: 85.5,
				pass: 150,
				fail: 10,
				audit: 5,
			});

			expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
			expect(res.body.fields).to.have.property("year");
		});

		it("should validate avg range (0-100)", async () => {
			await request(app).put("/api/v1/courses/cpsc310").send({
				title: "Software Engineering",
				dept: "Computer Science",
				code: "310",
			});

			const res = await request(app).put("/api/v1/courses/cpsc310/sections/001").send({
				instructor: "Smith, John",
				year: 2024,
				avg: 105,
				pass: 150,
				fail: 10,
				audit: 5,
			});

			expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
			expect(res.body.fields).to.have.property("avg");
		});

		it("should validate non-negative pass/fail/audit", async () => {
			await createCourse(app, "cpsc310", "Software Engineering", "Computer Science", "310");

			const res = await request(app).put("/api/v1/courses/cpsc310/sections/001").send({
				instructor: "Smith, John",
				year: 2024,
				avg: 85.5,
				pass: -10,
				fail: 10,
				audit: 5,
			});

			expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
			expect(res.body.fields).to.have.property("pass");
		});

		it("should return 404 before validation when course does not exist", async () => {
			const res = await request(app).put("/api/v1/courses/nonexistent/sections/001").send({
				// Invalid body — missing all required fields
			});

			expect(res).to.have.property("status", NOT_FOUND);
		});

		it("should include links in section 201 response", async () => {
			await createCourse(app, "cpsc310", "Software Engineering", "Computer Science", "310");

			const res = await request(app).put("/api/v1/courses/cpsc310/sections/001").send({
				instructor: "Smith, John",
				year: 2024,
				avg: 85.5,
				pass: 150,
				fail: 10,
				audit: 5,
			});

			expect(res).to.have.property("status", CREATED);
			expect(res.body).to.have.property("links");
			expect(res.body.links).to.have.property("self", "/api/v1/courses/cpsc310/sections/001");
			expect(res.body.links).to.have.property("course", "/api/v1/courses/cpsc310");
		});

		it("should reject year above 2099", async () => {
			await createCourse(app, "cpsc310", "Software Engineering", "Computer Science", "310");

			const res = await request(app).put("/api/v1/courses/cpsc310/sections/001").send({
				instructor: "Smith, John",
				year: 2100,
				avg: 85.5,
				pass: 150,
				fail: 10,
				audit: 5,
			});

			expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
			expect(res.body.fields).to.have.property("year");
		});

		it("should reject non-integer year", async () => {
			await createCourse(app, "cpsc310", "Software Engineering", "Computer Science", "310");

			const res = await request(app).put("/api/v1/courses/cpsc310/sections/001").send({
				instructor: "Smith, John",
				year: 2024.5,
				avg: 85.5,
				pass: 150,
				fail: 10,
				audit: 5,
			});

			expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
			expect(res.body.fields).to.have.property("year");
		});

		it("should reject negative avg", async () => {
			await createCourse(app, "cpsc310", "Software Engineering", "Computer Science", "310");

			const res = await request(app).put("/api/v1/courses/cpsc310/sections/001").send({
				instructor: "Smith, John",
				year: 2024,
				avg: -1,
				pass: 150,
				fail: 10,
				audit: 5,
			});

			expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
			expect(res.body.fields).to.have.property("avg");
		});
	});

	describe("DELETE /api/v1/courses/{course}/sections/{section}", function () {
		it("should return 404 if course does not exist when deleting section", async () => {
			const res = await request(app).delete("/api/v1/courses/nonexistent/sections/001");

			expect(res).to.have.property("status", NOT_FOUND);
		});

		it("should return 404 if section does not exist when deleting section", async () => {
			await request(app).put("/api/v1/courses/cpsc310").send({
				title: "Software Engineering",
				dept: "Computer Science",
				code: "310",
			});

			const res = await request(app).delete("/api/v1/courses/cpsc310/sections/001");

			expect(res).to.have.property("status", NOT_FOUND);
		});

		it("should delete a section", async () => {
			await createCourse(app, "cpsc310", "Software Engineering", "Computer Science", "310");
			await createSection(app, "cpsc310", "001", {
				instructor: "Smith, John",
				year: 2024,
				avg: 85.5,
				pass: 150,
				fail: 10,
				audit: 5,
			});

			const res = await request(app).delete("/api/v1/courses/cpsc310/sections/001");

			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.property("id", "001");
			expect(res.body).to.have.property("instructor", "Smith, John");
		});

		it("should return all section fields in delete response", async () => {
			await createCourse(app, "cpsc310", "Software Engineering", "Computer Science", "310");
			await createSection(app, "cpsc310", "001", {
				instructor: "Smith, John",
				year: 2024,
				avg: 85.5,
				pass: 150,
				fail: 10,
				audit: 5,
			});

			const res = await request(app).delete("/api/v1/courses/cpsc310/sections/001");

			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.property("id", "001");
			expect(res.body).to.have.property("instructor", "Smith, John");
			expect(res.body).to.have.property("year", 2024);
			expect(res.body).to.have.property("avg", 85.5);
			expect(res.body).to.have.property("pass", 150);
			expect(res.body).to.have.property("fail", 10);
			expect(res.body).to.have.property("audit", 5);
		});

		it("should return 404 on GET after section is deleted", async () => {
			await createCourse(app, "cpsc310", "Software Engineering", "Computer Science", "310");
			await createSection(app, "cpsc310", "001", {
				instructor: "Smith, John",
				year: 2024,
				avg: 85.5,
				pass: 150,
				fail: 10,
				audit: 5,
			});

			await request(app).delete("/api/v1/courses/cpsc310/sections/001");

			const res = await request(app).get("/api/v1/courses/cpsc310/sections/001");
			expect(res).to.have.property("status", NOT_FOUND);
		});
	});

	describe("POST /api/v1/search", function () {
		beforeEach(async () => {
			await createCourse(app, "cpsc310", "Software Engineering", "Computer Science", "310");
			await createSection(app, "cpsc310", "001", {
				instructor: "Smith, John",
				year: 2024,
				avg: 85.5,
				pass: 150,
				fail: 10,
				audit: 5,
			});

			await createCourse(app, "math100", "Calculus I", "Mathematics", "100");
			await createSection(app, "math100", "002", {
				instructor: "Johnson, Alice",
				year: 2024,
				avg: 92.0,
				pass: 180,
				fail: 5,
				audit: 3,
			});
		});

		it("should execute a basic query with empty filter", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: {},
						OPTIONS: {
							COLUMNS: ["title", "avg"],
						},
					},
				});

			expect(res).to.have.property("status", OK);
			expect(res.body).to.be.an("array");
			expect(res.body).to.have.lengthOf(2);
		});

		it("should support GT comparison", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: {
							GT: { avg: 90 },
						},
						OPTIONS: {
							COLUMNS: ["title", "avg"],
						},
					},
				});

			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.lengthOf(1);
			expect(res.body[0]).to.have.property("avg", 92.0);
		});

		it("should support LT comparison", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: {
							LT: { avg: 90 },
						},
						OPTIONS: {
							COLUMNS: ["title", "avg"],
						},
					},
				});

			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.lengthOf(1);
			expect(res.body[0]).to.have.property("avg", 85.5);
		});

		it("should support EQ comparison", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: {
							EQ: { year: 2024 },
						},
						OPTIONS: {
							COLUMNS: ["title", "year"],
						},
					},
				});

			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.lengthOf(2);
		});

		it("should support IS string matching", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: {
							IS: { dept: "Computer*" },
						},
						OPTIONS: {
							COLUMNS: ["title", "dept"],
						},
					},
				});

			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.lengthOf(1);
			expect(res.body[0]).to.have.property("dept", "Computer Science");
		});

		it("should support OR logic", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: {
							OR: [{ GT: { avg: 90 } }, { IS: { dept: "Computer*" } }],
						},
						OPTIONS: {
							COLUMNS: ["title", "avg"],
						},
					},
				});

			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.lengthOf(2);
		});

		it("should support AND logic", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: {
							AND: [{ GT: { avg: 80 } }, { IS: { dept: "Computer*" } }],
						},
						OPTIONS: {
							COLUMNS: ["title", "avg", "dept"],
						},
					},
				});

			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.lengthOf(1);
		});

		it("should support NOT logic", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: {
							NOT: { GT: { avg: 90 } },
						},
						OPTIONS: {
							COLUMNS: ["title", "avg"],
						},
					},
				});

			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.lengthOf(1);
			expect(res.body[0]).to.have.property("avg", 85.5);
		});

		it("should support ORDER sorting", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: {},
						OPTIONS: {
							COLUMNS: ["title", "avg"],
							ORDER: "avg",
						},
					},
				});

			expect(res).to.have.property("status", OK);
			expect(res.body[0]).to.have.property("avg", 85.5);
			expect(res.body[1]).to.have.property("avg", 92.0);
		});

		it("should reject query without WHERE", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						OPTIONS: {
							COLUMNS: ["title", "avg"],
						},
					},
				});

			expect(res).to.have.property("status", BAD_REQUEST);
		});

		it("should reject query without OPTIONS", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: {},
					},
				});

			expect(res).to.have.property("status", BAD_REQUEST);
		});

		it("should reject unknown column names", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: {},
						OPTIONS: {
							COLUMNS: ["unknown_field"],
						},
					},
				});

			expect(res).to.have.property("status", BAD_REQUEST);
		});

		it("should reject ORDER not in COLUMNS", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: {},
						OPTIONS: {
							COLUMNS: ["title"],
							ORDER: "avg",
						},
					},
				});

			expect(res).to.have.property("status", BAD_REQUEST);
		});

		it("should return 400 for empty COLUMNS array", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: {},
						OPTIONS: { COLUMNS: [] },
					},
				});

			expect(res).to.have.property("status", BAD_REQUEST);
		});

		it("should support IS exact match without wildcards", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: { IS: { dept: "Mathematics" } },
						OPTIONS: { COLUMNS: ["title", "dept"] },
					},
				});

			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.lengthOf(1);
			expect(res.body[0]).to.have.property("dept", "Mathematics");
		});

		it("should support IS suffix match with leading wildcard", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: { IS: { dept: "*Science" } },
						OPTIONS: { COLUMNS: ["title", "dept"] },
					},
				});

			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.lengthOf(1);
			expect(res.body[0]).to.have.property("dept", "Computer Science");
		});

		it("should support IS contains match with both wildcards", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: { IS: { dept: "*puter*" } },
						OPTIONS: { COLUMNS: ["title", "dept"] },
					},
				});

			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.lengthOf(1);
			expect(res.body[0]).to.have.property("dept", "Computer Science");
		});

		it("should support nested AND inside OR", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: {
							OR: [
								{
									AND: [{ GT: { avg: 90 } }, { IS: { dept: "Mathematics" } }],
								},
								{
									AND: [{ LT: { avg: 90 } }, { IS: { dept: "Computer*" } }],
								},
							],
						},
						OPTIONS: { COLUMNS: ["title", "avg", "dept"] },
					},
				});

			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.lengthOf(2);
		});

		it("should support ORDER by string column (alphabetical)", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: {},
						OPTIONS: {
							COLUMNS: ["title", "avg"],
							ORDER: "title",
						},
					},
				});

			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.lengthOf(2);
			// "Calculus I" comes before "Software Engineering" alphabetically
			expect(res.body[0]).to.have.property("title", "Calculus I");
			expect(res.body[1]).to.have.property("title", "Software Engineering");
		});

		it("should only include requested COLUMNS in result objects", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: {},
						OPTIONS: { COLUMNS: ["avg"] },
					},
				});

			expect(res).to.have.property("status", OK);
			expect(res.body).to.have.lengthOf(2);
			for (const item of res.body) {
				expect(Object.keys(item)).to.have.lengthOf(1);
				expect(item).to.have.property("avg");
				expect(item).to.not.have.property("title");
				expect(item).to.not.have.property("dept");
				expect(item).to.not.have.property("instructor");
			}
		});

		it("should reject v1 query with empty AND", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: { AND: [] },
						OPTIONS: { COLUMNS: ["title"] },
					},
				});

			expect(res).to.have.property("status", BAD_REQUEST);
			expect(res.body.message).to.include("AND");
		});

		it("should reject v1 query with invalid NOT payload", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: { NOT: 42 },
						OPTIONS: { COLUMNS: ["title"] },
					},
				});

			expect(res).to.have.property("status", BAD_REQUEST);
			expect(res.body.message).to.include("NOT");
		});

		it("should reject v1 query with GT on non-mfield", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: { GT: { title: 1 } },
						OPTIONS: { COLUMNS: ["title"] },
					},
				});

			expect(res).to.have.property("status", BAD_REQUEST);
			expect(res.body.message).to.include("GT");
		});

		it("should reject v1 query with invalid wildcard placement", async () => {
			const res = await request(app)
				.post("/api/v1/search")
				.send({
					kind: "course_offerings",
					query: {
						WHERE: { IS: { dept: "Com*uter" } },
						OPTIONS: { COLUMNS: ["dept"] },
					},
				});

			expect(res).to.have.property("status", BAD_REQUEST);
			expect(res.body.message).to.include("asterisks");
		});
	});

	describe("Integration", function () {
		describe("REST API v2 buildings and rooms", function () {
			it("should create and retrieve a building", async () => {
				const payload = {
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
				};

				const createRes = await request(app).put("/api/v2/buildings/DMP").send(payload);
				expect(createRes).to.have.property("status", CREATED);
				expect(createRes.body).to.deep.include({ id: "DMP", ...payload });
				expect(createRes.body.links).to.deep.equal({
					self: "/api/v2/buildings/DMP",
					rooms: "/api/v2/buildings/DMP/rooms",
				});

				const getRes = await request(app).get("/api/v2/buildings/DMP");
				expect(getRes).to.have.property("status", OK);
				expect(getRes.body).to.deep.include({ id: "DMP", ...payload });
			});

			it("should list buildings in id order with pagination metadata", async () => {
				await createBuilding(app, "BUCH", {
					name: "Buchanan",
					address: "1866 Main Mall V6T 1Z1",
					lat: 49.268,
					lon: -123.254,
				});
				await createBuilding(app, "DMP", {
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
				});
				await createBuilding(app, "ESB", {
					name: "Earth Sciences Building",
					address: "2207 Main Mall V6T 1Z4",
					lat: 49.26274,
					lon: -123.25224,
				});

				const res = await request(app).get("/api/v2/buildings?limit=2&offset=1");
				expect(res).to.have.property("status", OK);
				expect(res.body).to.deep.include({ total: 3, limit: 2, offset: 1 });
				expect(res.body.items).to.have.lengthOf(2);
				expect(res.body.items[0]).to.have.property("id", "DMP");
				expect(res.body.items[1]).to.have.property("id", "ESB");
			});

			it("should validate building payloads", async () => {
				const res = await request(app).put("/api/v2/buildings/DMP").send({ name: "Only Name" });
				expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
				expect(res.body).to.have.property("error", "Validation failed");
				expect(res.body.fields).to.have.property("address");
				expect(res.body.fields).to.have.property("lat");
				expect(res.body.fields).to.have.property("lon");
			});

			it("should create and retrieve a room for a building", async () => {
				await createBuilding(app, "DMP", {
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
				});

				const roomPayload = {
					building: "DMP",
					number: "101",
					type: "Open Design General Purpose",
					furniture: "Classroom-Movable Tables & Chairs",
					href: "http://students.ubc.ca/campus/discover/buildings-and-classrooms/room/DMP-101",
					seats: 40,
				};

				const createRes = await request(app).put("/api/v2/buildings/DMP/rooms/DMP_101").send(roomPayload);
				expect(createRes).to.have.property("status", CREATED);
				expect(createRes.body).to.deep.include({ id: "DMP_101", ...roomPayload });
				expect(createRes.body.links).to.deep.equal({
					self: "/api/v2/buildings/DMP/rooms/DMP_101",
					building: "/api/v2/buildings/DMP",
				});

				const getRes = await request(app).get("/api/v2/buildings/DMP/rooms/DMP_101");
				expect(getRes).to.have.property("status", OK);
				expect(getRes.body).to.deep.include({ id: "DMP_101", ...roomPayload });
			});

			it("should reject room creation when the parent building does not exist", async () => {
				const res = await request(app).put("/api/v2/buildings/DMP/rooms/DMP_101").send({
					building: "DMP",
					number: "101",
					type: "Open Design General Purpose",
					furniture: "Classroom-Movable Tables & Chairs",
					href: "http://students.ubc.ca/campus/discover/buildings-and-classrooms/room/DMP-101",
					seats: 40,
				});

				expect(res).to.have.property("status", NOT_FOUND);
				expect(res.body).to.have.property("error", "Not found");
			});

			it("should validate room payloads", async () => {
				await createBuilding(app, "DMP", {
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
				});

				const res = await request(app).put("/api/v2/buildings/DMP/rooms/DMP_101").send({
					building: "BUCH",
					number: 101,
					type: "Open Design General Purpose",
					seats: -1,
				});

				expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
				expect(res.body.fields).to.have.property("building", "must match parent building in path");
				expect(res.body.fields).to.have.property("number");
				expect(res.body.fields).to.have.property("furniture");
				expect(res.body.fields).to.have.property("href");
				expect(res.body.fields).to.have.property("seats", "expected a number >= 0");
			});

			it("should list rooms in id order with pagination metadata", async () => {
				await createBuilding(app, "DMP", {
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
				});

				await createRoom(app, "DMP", "DMP_110", {
					building: "DMP",
					number: "110",
					type: "Seminar",
					furniture: "Fixed Tables",
					href: "http://example.com/DMP-110",
					seats: 24,
				});
				await createRoom(app, "DMP", "DMP_101", {
					building: "DMP",
					number: "101",
					type: "Lecture",
					furniture: "Movable Chairs",
					href: "http://example.com/DMP-101",
					seats: 40,
				});
				await createRoom(app, "DMP", "DMP_201", {
					building: "DMP",
					number: "201",
					type: "Lab",
					furniture: "Lab Benches",
					href: "http://example.com/DMP-201",
					seats: 18,
				});

				const res = await request(app).get("/api/v2/buildings/DMP/rooms?limit=2&offset=0");
				expect(res).to.have.property("status", OK);
				expect(res.body).to.deep.include({ total: 3, limit: 2, offset: 0 });
				expect(res.body.items).to.have.lengthOf(2);
				expect(res.body.items[0]).to.have.property("id", "DMP_101");
				expect(res.body.items[1]).to.have.property("id", "DMP_110");
			});

			it("should reject rooms list with invalid limit parameter", async () => {
				await createBuilding(app, "DMP", {
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
				});

				const res = await request(app).get("/api/v2/buildings/DMP/rooms?limit=abc");
				expect(res).to.have.property("status", BAD_REQUEST);
				expect(res.body.params).to.have.property("limit");
			});

			it("should reject rooms list with limit out of range", async () => {
				await createBuilding(app, "DMP", {
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
				});

				const res = await request(app).get("/api/v2/buildings/DMP/rooms?limit=5001");
				expect(res).to.have.property("status", BAD_REQUEST);
				expect(res.body.params).to.have.property("limit");
			});

			it("should reject rooms list with invalid offset parameter", async () => {
				await createBuilding(app, "DMP", {
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
				});

				const res = await request(app).get("/api/v2/buildings/DMP/rooms?offset=-1");
				expect(res).to.have.property("status", BAD_REQUEST);
				expect(res.body.params).to.have.property("offset");
			});

			it("should delete a building and count removed rooms", async () => {
				await createBuilding(app, "DMP", {
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
				});
				await createRoom(app, "DMP", "DMP_101", {
					building: "DMP",
					number: "101",
					type: "Lecture",
					furniture: "Movable Chairs",
					href: "http://example.com/DMP-101",
					seats: 40,
				});
				await createRoom(app, "DMP", "DMP_102", {
					building: "DMP",
					number: "102",
					type: "Lecture",
					furniture: "Movable Chairs",
					href: "http://example.com/DMP-102",
					seats: 35,
				});

				const deleteRes = await request(app).delete("/api/v2/buildings/DMP");
				expect(deleteRes).to.have.property("status", OK);
				expect(deleteRes.body).to.deep.include({
					id: "DMP",
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
					rooms: 2,
				});

				const roomsRes = await request(app).get("/api/v2/buildings/DMP/rooms");
				expect(roomsRes).to.have.property("status", NOT_FOUND);
			});

			it("should delete a room successfully", async () => {
				await createBuilding(app, "DMP", {
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
				});
				await createRoom(app, "DMP", "DMP_101", {
					building: "DMP",
					number: "101",
					type: "Lecture",
					furniture: "Movable Chairs",
					href: "http://example.com/DMP-101",
					seats: 40,
				});

				const deleteRes = await request(app).delete("/api/v2/buildings/DMP/rooms/DMP_101");
				expect(deleteRes).to.have.property("status", OK);
				expect(deleteRes.body).to.have.property("id", "DMP_101");
				expect(deleteRes.body).to.have.property("building", "DMP");
				expect(deleteRes.body).to.have.property("seats", 40);

				const getRes = await request(app).get("/api/v2/buildings/DMP/rooms/DMP_101");
				expect(getRes).to.have.property("status", NOT_FOUND);
			});

			it("should return 404 when deleting non-existent room", async () => {
				await createBuilding(app, "DMP", {
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
				});

				const deleteRes = await request(app).delete("/api/v2/buildings/DMP/rooms/NONEXISTENT");
				expect(deleteRes).to.have.property("status", NOT_FOUND);
			});

			it("should return 404 when deleting room from non-existent building", async () => {
				const deleteRes = await request(app).delete("/api/v2/buildings/NONEXISTENT/rooms/ROOM_001");
				expect(deleteRes).to.have.property("status", NOT_FOUND);
			});

			it("should return NO_CONTENT when updating existing room", async () => {
				await createBuilding(app, "DMP", {
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.26125,
					lon: -123.24807,
				});
				await createRoom(app, "DMP", "DMP_101", {
					building: "DMP",
					number: "101",
					type: "Lecture",
					furniture: "Movable Chairs",
					href: "http://example.com/DMP-101",
					seats: 40,
				});

				// Update the existing room
				const updateRes = await request(app).put("/api/v2/buildings/DMP/rooms/DMP_101").send({
					building: "DMP",
					number: "102",
					type: "Seminar",
					furniture: "Fixed Tables",
					href: "http://example.com/DMP-102",
					seats: 30,
				});

				expect(updateRes).to.have.property("status", NO_CONTENT);

				// Verify the room was updated
				const getRes = await request(app).get("/api/v2/buildings/DMP/rooms/DMP_101");
				expect(getRes).to.have.property("status", OK);
				expect(getRes.body).to.have.property("number", "102");
				expect(getRes.body).to.have.property("seats", 30);
			});
		});
	});

	it("should support full upload → search flow", async () => {
		const zipBuffer = await createTestZip([
			{
				id: 42,
				Course: "110",
				Title: "Computation, Programs, and Programming",
				Professor: "Kiczales, Gregor",
				Subject: "cpsc",
				Section: "001",
				Year: "2019",
				Avg: 72.3,
				Pass: 200,
				Fail: 30,
				Audit: 10,
			},
			{
				id: 43,
				Course: "110",
				Title: "Computation, Programs, and Programming",
				Professor: "Van den Berg, Jan",
				Subject: "cpsc",
				Section: "002",
				Year: "2019",
				Avg: 68.1,
				Pass: 180,
				Fail: 40,
				Audit: 8,
			},
		]);

		const jobId = await uploadAndWait(app, zipBuffer);

		const statusRes = await request(app).get(`/api/v1/datasets/${jobId}`);
		expect(statusRes.body).to.have.property("status", "completed");

		const searchRes = await request(app)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: {
					WHERE: { GT: { avg: 70 } },
					OPTIONS: {
						COLUMNS: ["title", "avg", "instructor"],
						ORDER: "avg",
					},
				},
			});

		expect(searchRes).to.have.property("status", OK);
		expect(searchRes.body).to.have.lengthOf(1);
		expect(searchRes.body[0]).to.have.property("avg", 72.3);
		expect(searchRes.body[0]).to.have.property("instructor", "Kiczales, Gregor");
	});

	it("should set year to 1900 for 'overall' sections during upload", async () => {
		const zipBuffer = await createTestZip([
			{
				id: 50,
				Course: "310",
				Title: "Software Engineering",
				Professor: "",
				Subject: "cpsc",
				Section: "overall",
				Year: "2024",
				Avg: 80.0,
				Pass: 300,
				Fail: 20,
				Audit: 10,
			},
			{
				id: 51,
				Course: "310",
				Title: "Software Engineering",
				Professor: "Holmes, Reid",
				Subject: "cpsc",
				Section: "001",
				Year: "2024",
				Avg: 82.0,
				Pass: 150,
				Fail: 10,
				Audit: 5,
			},
		]);

		await uploadAndWait(app, zipBuffer);

		const overallRes = await request(app)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: {
					WHERE: { EQ: { year: 1900 } },
					OPTIONS: { COLUMNS: ["year", "avg"] },
				},
			});

		expect(overallRes).to.have.property("status", OK);
		expect(overallRes.body).to.have.lengthOf(1);
		expect(overallRes.body[0]).to.have.property("year", 1900);

		const normalRes = await request(app)
			.post("/api/v1/search")
			.send({
				kind: "course_offerings",
				query: {
					WHERE: { EQ: { year: 2024 } },
					OPTIONS: { COLUMNS: ["year", "avg"] },
				},
			});

		expect(normalRes).to.have.property("status", OK);
		expect(normalRes.body).to.have.lengthOf(1);
		expect(normalRes.body[0]).to.have.property("year", 2024);
	});

	it("should generate courseId as Subject + Course concatenation", async () => {
		const zipBuffer = await createTestZip([
			{
				id: 60,
				Course: "221",
				Title: "Introduction to Discrete Mathematics",
				Professor: "Wolf, Joel",
				Subject: "cpsc",
				Section: "001",
				Year: "2022",
				Avg: 71.5,
				Pass: 120,
				Fail: 15,
				Audit: 3,
			},
		]);

		await uploadAndWait(app, zipBuffer);

		const courseRes = await request(app).get("/api/v1/courses/cpsc221");
		expect(courseRes).to.have.property("status", OK);
		expect(courseRes.body).to.have.property("id", "cpsc221");
		expect(courseRes.body).to.have.property("dept", "cpsc");
		expect(courseRes.body).to.have.property("code", "221");
	});
	describe("POST /api/v2/search", function () {
		beforeEach(async () => {
			// Create course offerings data
			await createCourse(app, "cpsc310", "Software Engineering", "Computer Science", "310");
			await createSection(app, "cpsc310", "001", {
				instructor: "Smith, John",
				year: 2024,
				avg: 85.5,
				pass: 150,
				fail: 10,
				audit: 5,
			});
			await createSection(app, "cpsc310", "002", {
				instructor: "Johnson, Alice",
				year: 2024,
				avg: 88.0,
				pass: 160,
				fail: 8,
				audit: 3,
			});

			await createCourse(app, "math100", "Calculus I", "Mathematics", "100");
			await createSection(app, "math100", "001", {
				instructor: "Brown, Bob",
				year: 2024,
				avg: 92.0,
				pass: 180,
				fail: 5,
				audit: 2,
			});

			// Create facilities data (buildings and rooms)
			await createBuilding(app, "DMP", {
				name: "Hugh Dempster Pavilion",
				address: "6245 Agronomy Road",
				lat: 49.26125,
				lon: -123.24807,
			});
			await createBuilding(app, "BUCH", {
				name: "Buchanan",
				address: "1866 Main Mall",
				lat: 49.268,
				lon: -123.254,
			});

			await createRoom(app, "DMP", "DMP_101", {
				building: "DMP",
				number: "101",
				type: "Lecture",
				furniture: "Movable Chairs",
				href: "http://example.com/DMP-101",
				seats: 40,
			});
			await createRoom(app, "DMP", "DMP_102", {
				building: "DMP",
				number: "102",
				type: "Lecture",
				furniture: "Fixed Tables",
				href: "http://example.com/DMP-102",
				seats: 35,
			});
			await createRoom(app, "BUCH", "BUCH_201", {
				building: "BUCH",
				number: "201",
				type: "Seminar",
				furniture: "Conference Table",
				href: "http://example.com/BUCH-201",
				seats: 24,
			});
		});

		describe("v2 Search - Course Offerings", function () {
			it("should search course_offerings with empty filter", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "course_offerings",
						query: {
							WHERE: {},
							OPTIONS: { COLUMNS: ["title", "avg"] },
						},
					});

				expect(res).to.have.property("status", OK);
				expect(res.body).to.be.an("array").with.lengthOf(3);
			});

			it("should search course_offerings with GT filter", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "course_offerings",
						query: {
							WHERE: { GT: { avg: 90 } },
							OPTIONS: { COLUMNS: ["title", "instructor", "avg"] },
						},
					});

				expect(res).to.have.property("status", OK);
				expect(res.body).to.have.lengthOf(1);
				expect(res.body[0]).to.have.property("avg", 92.0);
			});

			it("should search course_offerings with AND filter", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "course_offerings",
						query: {
							WHERE: {
								AND: [{ GT: { avg: 85 } }, { IS: { dept: "Computer*" } }],
							},
							OPTIONS: { COLUMNS: ["title", "avg", "dept"] },
						},
					});

				expect(res).to.have.property("status", OK);
				expect(res.body).to.have.lengthOf(2);
				expect(res.body[0].avg).to.be.greaterThan(85);
				expect(res.body[1].avg).to.be.greaterThan(85);
			});

			it("should search course_offerings with multi-key ORDER", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "course_offerings",
						query: {
							WHERE: {},
							OPTIONS: {
								COLUMNS: ["title", "avg", "year"],
								ORDER: { dir: "DOWN", keys: ["avg", "title"] },
							},
						},
					});

				expect(res).to.have.property("status", OK);
				expect(res.body).to.have.lengthOf(3);
				expect(res.body[0].avg).to.be.greaterThanOrEqual(res.body[1].avg);
			});

			it("should reject course_offerings query without kind", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						query: { WHERE: {}, OPTIONS: { COLUMNS: ["title"] } },
					});

				expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
				expect(res.body.fields).to.have.property("kind");
			});

			it("should reject course_offerings query with invalid kind", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "invalid_kind",
						query: { WHERE: {}, OPTIONS: { COLUMNS: ["title"] } },
					});

				expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
				expect(res.body.fields).to.have.property("kind");
			});

			it("should reject course_offerings query with unknown columns", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "course_offerings",
						query: {
							WHERE: {},
							OPTIONS: { COLUMNS: ["unknown_field"] },
						},
					});

				expect(res).to.have.property("status", BAD_REQUEST);
				expect(res.body.message).to.include("Unknown key");
			});

			it("should reject course_offerings query with ORDER key not in COLUMNS", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "course_offerings",
						query: {
							WHERE: {},
							OPTIONS: {
								COLUMNS: ["title"],
								ORDER: { dir: "UP", keys: ["avg"] },
							},
						},
					});

				expect(res).to.have.property("status", BAD_REQUEST);
			});
		});

		describe("v2 Search - Facilities", function () {
			it("should search facilities with empty filter", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "facilities",
						query: {
							WHERE: {},
							OPTIONS: { COLUMNS: ["name", "number", "seats"] },
						},
					});

				expect(res).to.have.property("status", OK);
				expect(res.body).to.be.an("array");
				expect(res.body).to.have.lengthOf(3); // 3 rooms total
			});

			it("should search facilities with GT filter on seats", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "facilities",
						query: {
							WHERE: { GT: { seats: 35 } },
							OPTIONS: { COLUMNS: ["name", "number", "seats"] },
						},
					});

				expect(res).to.have.property("status", OK);
				expect(res.body).to.have.lengthOf(1);
				expect(res.body[0]).to.have.property("seats", 40);
			});

			it("should search facilities with IS filter on type", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "facilities",
						query: {
							WHERE: { IS: { type: "Lecture" } },
							OPTIONS: { COLUMNS: ["number", "type"] },
						},
					});

				expect(res).to.have.property("status", OK);
				expect(res.body).to.have.lengthOf(2);
				for (const item of res.body) {
					expect(item).to.have.property("type", "Lecture");
				}
			});

			it("should search facilities with wildcard pattern matching", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "facilities",
						query: {
							WHERE: { IS: { furniture: "*Table*" } },
							OPTIONS: { COLUMNS: ["number", "furniture"] },
						},
					});

				expect(res).to.have.property("status", OK);
				expect(res.body.length).to.be.greaterThan(0);
			});

			it("should search facilities with multi-key sort", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "facilities",
						query: {
							WHERE: {},
							OPTIONS: {
								COLUMNS: ["building", "number", "seats"],
								ORDER: { dir: "DOWN", keys: ["building", "seats"] },
							},
						},
					});

				expect(res).to.have.property("status", OK);
				expect(res.body).to.have.lengthOf(3);
				// Verify we got all rooms
				expect(res.body[0]).to.have.property("building");
				expect(res.body[0]).to.have.property("seats");
			});

			it("should reject facilities query with course_offerings columns", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "facilities",
						query: {
							WHERE: {},
							OPTIONS: { COLUMNS: ["instructor"] },
						},
					});

				expect(res).to.have.property("status", BAD_REQUEST);
			});
		});

		describe("v2 Search - Aggregation with GROUP and APPLY", function () {
			it("should aggregate facilities by building with COUNT", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "facilities",
						query: {
							WHERE: {},
							OPTIONS: {
								COLUMNS: ["building", "roomCount"],
							},
							TRANSFORMATIONS: {
								GROUP: ["building"],
								APPLY: [{ roomCount: { COUNT: "number" } }],
							},
						},
					});

				expect(res).to.have.property("status", OK);
				expect(res.body).to.have.lengthOf(2); // 2 buildings
				const dmpRow = res.body.find((r: any) => r.building === "DMP");
				expect(dmpRow).to.have.property("roomCount", 2);
				const buchRow = res.body.find((r: any) => r.building === "BUCH");
				expect(buchRow).to.have.property("roomCount", 1);
			});

			it("should aggregate facilities by building with MAX seats", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "facilities",
						query: {
							WHERE: {},
							OPTIONS: {
								COLUMNS: ["building", "maxSeats"],
							},
							TRANSFORMATIONS: {
								GROUP: ["building"],
								APPLY: [{ maxSeats: { MAX: "seats" } }],
							},
						},
					});

				expect(res).to.have.property("status", OK);
				expect(res.body).to.have.lengthOf(2);
				const dmpRow = res.body.find((r: any) => r.building === "DMP");
				expect(dmpRow).to.have.property("maxSeats", 40);
			});

			it("should aggregate facilities with MIN seats", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "facilities",
						query: {
							WHERE: {},
							OPTIONS: {
								COLUMNS: ["building", "minSeats"],
							},
							TRANSFORMATIONS: {
								GROUP: ["building"],
								APPLY: [{ minSeats: { MIN: "seats" } }],
							},
						},
					});

				expect(res).to.have.property("status", OK);
				expect(res.body).to.have.lengthOf(2);
				const dmpRow = res.body.find((r: any) => r.building === "DMP");
				expect(dmpRow).to.have.property("minSeats", 35);
			});

			it("should aggregate facilities with AVG seats (rounded to 2 decimals)", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "facilities",
						query: {
							WHERE: {},
							OPTIONS: {
								COLUMNS: ["building", "avgSeats"],
							},
							TRANSFORMATIONS: {
								GROUP: ["building"],
								APPLY: [{ avgSeats: { AVG: "seats" } }],
							},
						},
					});

				expect(res).to.have.property("status", OK);
				expect(res.body).to.have.lengthOf(2);
				const dmpRow = res.body.find((r: any) => r.building === "DMP");
				// (40 + 35) / 2 = 37.5
				expect(dmpRow).to.have.property("avgSeats", 37.5);
				// Verify it's a number with max 2 decimal places
				expect((dmpRow.avgSeats * 100) % 1).to.equal(0);
			});

			it("should aggregate facilities with SUM seats", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "facilities",
						query: {
							WHERE: {},
							OPTIONS: {
								COLUMNS: ["building", "totalSeats"],
							},
							TRANSFORMATIONS: {
								GROUP: ["building"],
								APPLY: [{ totalSeats: { SUM: "seats" } }],
							},
						},
					});

				expect(res).to.have.property("status", OK);
				expect(res.body).to.have.lengthOf(2);
				const dmpRow = res.body.find((r: any) => r.building === "DMP");
				expect(dmpRow).to.have.property("totalSeats", 75);
			});

			it("should reject aggregation when COLUMNS has field not in GROUP or APPLY", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "facilities",
						query: {
							WHERE: {},
							OPTIONS: {
								COLUMNS: ["building", "number", "roomCount"],
							},
							TRANSFORMATIONS: {
								GROUP: ["building"],
								APPLY: [{ roomCount: { COUNT: "number" } }],
							},
						},
					});

				expect(res).to.have.property("status", BAD_REQUEST);
			});

			it("should support aggregation with WHERE clause", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "facilities",
						query: {
							WHERE: { GT: { seats: 30 } },
							OPTIONS: {
								COLUMNS: ["building", "largeRoomCount"],
							},
							TRANSFORMATIONS: {
								GROUP: ["building"],
								APPLY: [{ largeRoomCount: { COUNT: "seats" } }],
							},
						},
					});

				expect(res).to.have.property("status", OK);
				// Only DMP has rooms with seats > 30 (both 40 and 35)
				expect(res.body).to.have.lengthOf(1);
			});
		});

		describe("v2 Search - Error Cases", function () {
			it("should reject v2 query WHERE with multiple top-level filters", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "course_offerings",
						query: {
							WHERE: { GT: { avg: 80 }, LT: { avg: 90 } },
							OPTIONS: { COLUMNS: ["avg"] },
						},
					});

				expect(res).to.have.property("status", BAD_REQUEST);
				expect(res.body.message).to.include("WHERE");
			});

			it("should reject v2 query with empty OR array", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "course_offerings",
						query: {
							WHERE: { OR: [] },
							OPTIONS: { COLUMNS: ["title"] },
						},
					});

				expect(res).to.have.property("status", BAD_REQUEST);
				expect(res.body.message).to.include("OR");
			});

			it("should reject v2 query with invalid NOT payload", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "course_offerings",
						query: {
							WHERE: { NOT: "invalid" },
							OPTIONS: { COLUMNS: ["title"] },
						},
					});

				expect(res).to.have.property("status", BAD_REQUEST);
				expect(res.body.message).to.include("NOT");
			});

			it("should reject v2 query with invalid wildcard placement", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "facilities",
						query: {
							WHERE: { IS: { type: "Lec*ture" } },
							OPTIONS: { COLUMNS: ["type"] },
						},
					});

				expect(res).to.have.property("status", BAD_REQUEST);
				expect(res.body.message).to.include("asterisks");
			});

			it("should reject v2 ORDER with invalid dir", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "course_offerings",
						query: {
							WHERE: {},
							OPTIONS: {
								COLUMNS: ["title", "avg"],
								ORDER: { dir: "SIDEWAYS", keys: ["avg"] },
							},
						},
					});

				expect(res).to.have.property("status", BAD_REQUEST);
				expect(res.body.message).to.include("sort direction");
			});

			it("should reject v2 ORDER when keys is not an array", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "course_offerings",
						query: {
							WHERE: {},
							OPTIONS: {
								COLUMNS: ["title", "avg"],
								ORDER: { dir: "UP", keys: "avg" },
							},
						},
					});

				expect(res).to.have.property("status", BAD_REQUEST);
				expect(res.body.message).to.include("ORDER keys");
			});

			it("should reject v2 query with TRANSFORMATIONS missing GROUP", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "facilities",
						query: {
							WHERE: {},
							OPTIONS: { COLUMNS: ["building", "roomCount"] },
							TRANSFORMATIONS: { APPLY: [{ roomCount: { COUNT: "number" } }] },
						},
					});

				expect(res).to.have.property("status", BAD_REQUEST);
				expect(res.body.message).to.include("GROUP");
			});

			it("should reject v2 query with duplicate apply keys", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "facilities",
						query: {
							WHERE: {},
							OPTIONS: { COLUMNS: ["building", "dup"] },
							TRANSFORMATIONS: {
								GROUP: ["building"],
								APPLY: [{ dup: { COUNT: "number" } }, { dup: { COUNT: "seats" } }],
							},
						},
					});

				expect(res).to.have.property("status", BAD_REQUEST);
				expect(res.body.message).to.include("Duplicate applykey");
			});

			it("should reject v2 query with AVG on sfield", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "facilities",
						query: {
							WHERE: {},
							OPTIONS: { COLUMNS: ["building", "badAvg"] },
							TRANSFORMATIONS: {
								GROUP: ["building"],
								APPLY: [{ badAvg: { AVG: "name" } }],
							},
						},
					});

				expect(res).to.have.property("status", BAD_REQUEST);
				expect(res.body.message).to.include("mfields");
			});

			it("should reject query without WHERE field", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "course_offerings",
						query: {
							OPTIONS: { COLUMNS: ["title"] },
						},
					});

				expect(res).to.have.property("status", BAD_REQUEST);
				expect(res.body.message).to.include("WHERE");
			});

			it("should reject query without OPTIONS field", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "course_offerings",
						query: {
							WHERE: {},
						},
					});

				expect(res).to.have.property("status", BAD_REQUEST);
				expect(res.body.message).to.include("OPTIONS");
			});

			it("should reject query without COLUMNS in OPTIONS", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "course_offerings",
						query: {
							WHERE: {},
							OPTIONS: {},
						},
					});

				expect(res).to.have.property("status", BAD_REQUEST);
				expect(res.body.message).to.include("COLUMNS");
			});

			it("should reject query with empty COLUMNS array", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						kind: "course_offerings",
						query: {
							WHERE: {},
							OPTIONS: { COLUMNS: [] },
						},
					});

				expect(res).to.have.property("status", BAD_REQUEST);
			});

			it("should reject non-object query body", async () => {
				const res = await request(app).post("/api/v2/search").send({
					kind: "course_offerings",
					query: [],
				});

				expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
			});

			it("should reject missing kind field", async () => {
				const res = await request(app)
					.post("/api/v2/search")
					.send({
						query: { WHERE: {}, OPTIONS: { COLUMNS: ["title"] } },
					});

				expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
				expect(res.body.fields).to.have.property("kind");
			});

			it("should reject missing query field", async () => {
				const res = await request(app).post("/api/v2/search").send({
					kind: "course_offerings",
				});

				expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
				expect(res.body.fields).to.have.property("query");
			});
		});
	});

	describe("POST /api/v2/datasets", function () {
		it("should process facilities upload and load building and room resources", async () => {
			const originalFetch = (global as any).fetch;
			(global as any).fetch = async () => ({
				ok: true,
				json: async () => ({ lat: 49.2606, lon: -123.246 }),
			});

			try {
				const zip = new JSZip();
				zip.file(
					"index.htm",
					`<html><body>
					<table class="views-table">
						<tr>
							<td class="views-field-title"><a href="./rooms/DMP.htm">Hugh Dempster Pavilion</a></td>
							<td class="views-field-field-building-code">DMP</td>
							<td class="views-field-field-building-address">6245 Agronomy Road V6T 1Z4</td>
						</tr>
					</table>
					</body></html>`
				);
				zip.file(
					"rooms/DMP.htm",
					`<html><body>
					<table class="views-table">
						<tr>
							<td class="views-field-field-room-number"><a>101</a></td>
							<td class="views-field-field-room-capacity">40</td>
							<td class="views-field-field-room-furniture">Classroom-Movable Tables &amp; Chairs</td>
							<td class="views-field-field-room-type">Open Design General Purpose</td>
							<td class="views-field-nothing"><a href="http://students.ubc.ca/room/DMP-101">More info</a></td>
						</tr>
					</table>
					</body></html>`
				);

				const zipBuffer = await zip.generateAsync({ type: "nodebuffer" });
				const uploadRes = await request(app)
					.post("/api/v2/datasets")
					.field("kind", "facilities")
					.attach("archive", zipBuffer, "facilities.zip");

				expect(uploadRes).to.have.property("status", ACCEPTED);
				const jobId = uploadRes.body.id;
				await new Promise((resolve) => setTimeout(resolve, 400));

				const statusRes = await request(app).get(`/api/v2/datasets/${jobId}`);
				expect(statusRes).to.have.property("status", OK);
				expect(statusRes.body).to.have.property("status", "completed");

				const buildingRes = await request(app).get("/api/v2/buildings/DMP");
				expect(buildingRes).to.have.property("status", OK);
				expect(buildingRes.body).to.include({
					id: "DMP",
					name: "Hugh Dempster Pavilion",
					address: "6245 Agronomy Road V6T 1Z4",
					lat: 49.2606,
					lon: -123.246,
				});

				const roomRes = await request(app).get("/api/v2/buildings/DMP/rooms/DMP_101");
				expect(roomRes).to.have.property("status", OK);
				expect(roomRes.body).to.include({
					id: "DMP_101",
					building: "DMP",
					number: "101",
					seats: 40,
					type: "Open Design General Purpose",
				});
			} finally {
				(global as any).fetch = originalFetch;
			}
		});

		it("should complete course_offerings upload when courses directory exists but is empty", async () => {
			const zip = new JSZip();
			zip.folder("courses");
			const zipBuffer = await zip.generateAsync({ type: "nodebuffer" });

			const uploadRes = await request(app)
				.post("/api/v2/datasets")
				.field("kind", "course_offerings")
				.attach("archive", zipBuffer, "courses.zip");

			expect(uploadRes).to.have.property("status", ACCEPTED);
			const jobId = uploadRes.body.id;
			await new Promise((resolve) => setTimeout(resolve, 400));

			const statusRes = await request(app).get(`/api/v2/datasets/${jobId}`);
			expect(statusRes).to.have.property("status", OK);
			expect(statusRes.body).to.have.property("status", "completed");
		});

		it("should accept facilities dataset upload with kind", async () => {
			const zip = new JSZip();
			zip.file("index.htm", "<html><body>test</body></html>");
			const zipBuffer = await zip.generateAsync({ type: "nodebuffer" });

			const res = await request(app)
				.post("/api/v2/datasets")
				.field("kind", "facilities")
				.attach("archive", zipBuffer, "facilities.zip");

			expect(res).to.have.property("status", ACCEPTED);
			expect(res.body).to.have.property("id");
			expect(res.body).to.have.property("status", "processing");
			expect(res.body).to.have.property("kind", "facilities");
		});

		it("should reject v2 datasets upload without kind field", async () => {
			const zip = new JSZip();
			const zipBuffer = await zip.generateAsync({ type: "nodebuffer" });

			const res = await request(app).post("/api/v2/datasets").attach("archive", zipBuffer, "facilities.zip");

			expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
			expect(res.body.fields).to.have.property("kind");
		});

		it("should reject v2 datasets with invalid kind value", async () => {
			const zip = new JSZip();
			const zipBuffer = await zip.generateAsync({ type: "nodebuffer" });

			const res = await request(app)
				.post("/api/v2/datasets")
				.field("kind", "invalid")
				.attach("archive", zipBuffer, "data.zip");

			expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
			expect(res.body.fields).to.have.property("kind");
		});

		it("should accept both course_offerings and facilities kinds", async () => {
			const zip1 = new JSZip();
			zip1.file("courses/test.json", JSON.stringify({ result: [] }));
			const zipBuffer1 = await zip1.generateAsync({ type: "nodebuffer" });

			const res1 = await request(app)
				.post("/api/v2/datasets")
				.field("kind", "course_offerings")
				.attach("archive", zipBuffer1, "courses.zip");
			expect(res1).to.have.property("status", ACCEPTED);
			expect(res1.body).to.have.property("kind", "course_offerings");

			const zip2 = new JSZip();
			zip2.file("index.htm", "<html></html>");
			const zipBuffer2 = await zip2.generateAsync({ type: "nodebuffer" });

			const res2 = await request(app)
				.post("/api/v2/datasets")
				.field("kind", "facilities")
				.attach("archive", zipBuffer2, "facilities.zip");
			expect(res2).to.have.property("status", ACCEPTED);
			expect(res2.body).to.have.property("kind", "facilities");
		});

		it("should reject v2 datasets upload without archive file", async () => {
			const res = await request(app).post("/api/v2/datasets").field("kind", "facilities");

			expect(res).to.have.property("status", UNPROCESSABLE_ENTITY);
			expect(res.body.fields).to.have.property("archive");
		});

		it("should return 404 for non-existent v2 dataset job", async () => {
			const res = await request(app).get("/api/v2/datasets/nonexistent");

			expect(res).to.have.property("status", NOT_FOUND);
		});

		it("should retrieve v2 dataset job status", async () => {
			const zip = new JSZip();
			zip.file("index.htm", "<html></html>");
			const zipBuffer = await zip.generateAsync({ type: "nodebuffer" });

			const uploadRes = await request(app)
				.post("/api/v2/datasets")
				.field("kind", "facilities")
				.attach("archive", zipBuffer, "facilities.zip");

			const jobId = uploadRes.body.id;
			await new Promise((resolve) => setTimeout(resolve, 200));

			const statusRes = await request(app).get(`/api/v2/datasets/${jobId}`);
			expect(statusRes).to.have.property("status", OK);
			expect(statusRes.body).to.have.property("id", jobId);
			expect(statusRes.body).to.have.property("status");
			expect(["processing", "completed", "failed"]).to.include(statusRes.body.status);
			expect(statusRes.body).to.have.property("kind", "facilities");
		});

		it("should mark facilities job failed for invalid zip data", async () => {
			const invalidBuffer = Buffer.from("not-a-zip");

			const uploadRes = await request(app)
				.post("/api/v2/datasets")
				.field("kind", "facilities")
				.attach("archive", invalidBuffer, "bad.zip");

			expect(uploadRes).to.have.property("status", ACCEPTED);
			const jobId = uploadRes.body.id;
			await new Promise((resolve) => setTimeout(resolve, 400));

			const statusRes = await request(app).get(`/api/v2/datasets/${jobId}`);
			expect(statusRes).to.have.property("status", OK);
			expect(statusRes.body).to.have.property("status", "failed");
			expect(statusRes.body.message).to.include("valid zip");
		});

		it("should mark facilities job failed when index.htm is missing", async () => {
			const zip = new JSZip();
			zip.file("rooms/test.htm", "<html></html>");
			const zipBuffer = await zip.generateAsync({ type: "nodebuffer" });

			const uploadRes = await request(app)
				.post("/api/v2/datasets")
				.field("kind", "facilities")
				.attach("archive", zipBuffer, "facilities.zip");

			expect(uploadRes).to.have.property("status", ACCEPTED);
			const jobId = uploadRes.body.id;
			await new Promise((resolve) => setTimeout(resolve, 400));

			const statusRes = await request(app).get(`/api/v2/datasets/${jobId}`);
			expect(statusRes).to.have.property("status", OK);
			expect(statusRes.body).to.have.property("status", "failed");
			expect(statusRes.body.message).to.include("Missing index.htm");
		});

		it("should mark facilities job failed when index has no building table", async () => {
			const zip = new JSZip();
			zip.file("index.htm", "<html><body><p>No table here</p></body></html>");
			const zipBuffer = await zip.generateAsync({ type: "nodebuffer" });

			const uploadRes = await request(app)
				.post("/api/v2/datasets")
				.field("kind", "facilities")
				.attach("archive", zipBuffer, "facilities.zip");

			expect(uploadRes).to.have.property("status", ACCEPTED);
			const jobId = uploadRes.body.id;
			await new Promise((resolve) => setTimeout(resolve, 400));

			const statusRes = await request(app).get(`/api/v2/datasets/${jobId}`);
			expect(statusRes).to.have.property("status", OK);
			expect(statusRes.body).to.have.property("status", "failed");
			expect(statusRes.body.message).to.include("No building table");
		});

		it("should include facilities upload stats for buildings and rooms", async () => {
			const originalFetch = (global as any).fetch;
			(global as any).fetch = async () => ({
				ok: true,
				json: async () => ({ lat: 49.26, lon: -123.24 }),
			});

			try {
				const zip = new JSZip();
				zip.file(
					"index.htm",
					`<html><body><table class="views-table"><tr>
					<td class="views-field-title"><a href="./rooms/BLDG.htm">Building One</a></td>
					<td class="views-field-field-building-code">BLDG</td>
					<td class="views-field-field-building-address">123 Main St</td>
					</tr></table></body></html>`
				);
				zip.file(
					"rooms/BLDG.htm",
					`<html><body><table class="views-table"><tr>
					<td class="views-field-field-room-number"><a>101</a></td>
					<td class="views-field-field-room-capacity">55</td>
					<td class="views-field-field-room-furniture">Tables</td>
					<td class="views-field-field-room-type">Lecture</td>
					<td class="views-field-nothing"><a href="http://x/BLDG-101">Link</a></td>
					</tr></table></body></html>`
				);

				const zipBuffer = await zip.generateAsync({ type: "nodebuffer" });
				const uploadRes = await request(app)
					.post("/api/v2/datasets")
					.field("kind", "facilities")
					.attach("archive", zipBuffer, "facilities.zip");

				expect(uploadRes).to.have.property("status", ACCEPTED);
				const jobId = uploadRes.body.id;
				await new Promise((resolve) => setTimeout(resolve, 450));

				const statusRes = await request(app).get(`/api/v2/datasets/${jobId}`);
				expect(statusRes).to.have.property("status", OK);
				expect(statusRes.body).to.have.property("status", "completed");
				expect(statusRes.body).to.have.property("stats");
				expect(statusRes.body.stats).to.include({
					buildings_added: 1,
					buildings_modified: 0,
					rooms_added: 1,
					rooms_modified: 0,
				});
			} finally {
				(global as any).fetch = originalFetch;
			}
		});

		it("should parse facilities row with MAUD class corruption pattern", async () => {
			const originalFetch = (global as any).fetch;
			(global as any).fetch = async () => ({
				ok: true,
				json: async () => ({ lat: 49.26, lon: -123.24 }),
			});

			try {
				const zip = new JSZip();
				zip.file(
					"index.htm",
					`<html><body><table class="views-table"><tr>
					<td class="views-field-title"><a href="./rooms/MAUD.htm">M Building</a></td>
					<td class="views-field-field-building-code">MAUD</td>
					<td class="views-field-field-building-address">456 Main St</td>
					</tr></table></body></html>`
				);
				zip.file(
					"rooms/MAUD.htm",
					`<html><body><table class="views-table"><tr>
					<td class="views-field-field-room-number"><a>100</a></td>
					<td class="views-field-field-room-capacity">33</td>
					<td class="views-field-field-room-furMAUDure">Movable Chairs</td>
					<td class="views-field-field-room-type">Classroom</td>
					<td class="views-field-MAUDhing"><a href="http://x/MAUD-100">Link</a></td>
					</tr></table></body></html>`
				);

				const zipBuffer = await zip.generateAsync({ type: "nodebuffer" });
				const uploadRes = await request(app)
					.post("/api/v2/datasets")
					.field("kind", "facilities")
					.attach("archive", zipBuffer, "facilities.zip");

				expect(uploadRes).to.have.property("status", ACCEPTED);
				const jobId = uploadRes.body.id;
				await new Promise((resolve) => setTimeout(resolve, 450));

				const statusRes = await request(app).get(`/api/v2/datasets/${jobId}`);
				expect(statusRes).to.have.property("status", OK);
				expect(statusRes.body).to.have.property("status", "completed");
				expect(statusRes.body.stats).to.include({
					buildings_added: 1,
					rooms_added: 1,
				});

				const roomRes = await request(app).get("/api/v2/buildings/MAUD/rooms/MAUD_100");
				expect(roomRes).to.have.property("status", OK);
				expect(roomRes.body).to.include({
					id: "MAUD_100",
					building: "MAUD",
					number: "100",
					seats: 33,
				});
			} finally {
				(global as any).fetch = originalFetch;
			}
		});
	});
});
