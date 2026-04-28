import type { DatasetJob, SectionData, Query, V2Query } from "../types";

const API_V1 = "/api/v1";
const API_V2 = "/api/v2";

export const api = {
	uploadDataset: async (file: File, kind: string = "course_offerings"): Promise<DatasetJob> => {
		const formData = new FormData();
		formData.append("kind", kind);
		formData.append("archive", file);

		const response = await fetch(`${API_V2}/datasets`, {
			method: "POST",
			body: formData,
		});

		if (!response.ok) {
			const errorData = await response.json().catch(() => ({}));
			throw new Error(errorData.message || `Upload failed: ${response.statusText}`);
		}

		return response.json();
	},

	getJobStatus: async (id: string): Promise<DatasetJob> => {
		const response = await fetch(`${API_V2}/datasets/${id}`);

		if (!response.ok) {
			const errorData = await response.json().catch(() => ({}));
			throw new Error(errorData.message || `Status check failed: ${response.statusText}`);
		}

		return response.json();
	},

	searchCourses: async (query: Query): Promise<SectionData[]> => {
		const response = await fetch(`${API_V1}/search`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				kind: "course_offerings",
				query: query,
			}),
		});

		if (!response.ok) {
			const errorData = await response.json().catch(() => ({}));
			throw new Error(errorData.message || `Search failed: ${response.statusText}`);
		}

		return response.json();
	},

	searchV2: async (kind: string, query: V2Query): Promise<any[]> => {
		const response = await fetch(`${API_V2}/search`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
			},
			body: JSON.stringify({ kind, query }),
		});

		if (!response.ok) {
			const errorData = await response.json().catch(() => ({}));
			throw new Error(errorData.message || `Search failed: ${response.statusText}`);
		}

		return response.json();
	},

	getDepartments: async (): Promise<string[]> => {
		try {
			const response = await fetch(`${API_V1}/search`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					kind: "course_offerings",
					query: {
						WHERE: {},
						OPTIONS: { COLUMNS: ["dept"] },
					},
				}),
			});

			if (!response.ok) {
				return [];
			}

			const data: { dept: string }[] = await response.json();
			const uniqueDepts = Array.from(new Set(data.map((item) => item.dept))).sort();
			return uniqueDepts;
		} catch (error) {
			console.error("Failed to fetch departments", error);
			return [];
		}
	},
};
