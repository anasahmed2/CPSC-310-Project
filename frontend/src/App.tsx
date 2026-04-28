import { useState, useEffect, useCallback } from "react";
import { Layout } from "./components/Layout";
import { DatasetUploadModal } from "./components/DatasetUploadModal";
import { FilterControls } from "./components/FilterControls";
import { DataTable } from "./components/DataTable";
import { Pagination } from "./components/Pagination";
import { InsightsPage } from "./components/InsightsPage";
import { api } from "./services/api";
import type { SectionData } from "./types";
import { toast } from "sonner";

const COLUMNS = [
	{ key: "dept" as const, label: "Department", sortable: true },
	{ key: "code" as const, label: "Code", sortable: true },
	{ key: "title" as const, label: "Title", sortable: true },
	{ key: "year" as const, label: "Year", sortable: true },
	{ key: "instructor" as const, label: "Instructor", sortable: true },
	{ key: "avg" as const, label: "Average", sortable: true },
];

type View = "explorer" | "insights";

function App() {
	const [view, setView] = useState<View>("explorer");
	const [isUploadOpen, setIsUploadOpen] = useState(false);
	const [loading, setLoading] = useState(false);
	const [allData, setAllData] = useState<SectionData[]>([]);

	// Pagination State
	const [currentPage, setCurrentPage] = useState(1);
	const [pageSize, setPageSize] = useState(100);

	// Filter State
	const [filters, setFilters] = useState<{
		dept: string[];
		yearMin: number | "";
		yearMax: number | "";
		instructor: string;
	}>({
		dept: [],
		yearMin: "",
		yearMax: "",
		instructor: "",
	});

	// Sort State
	const [sortColumn, setSortColumn] = useState<string | null>(null);
	const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");

	const fetchData = useCallback(async () => {
		setLoading(true);
		try {
			// Build Query
			const conditions: any[] = [];

			// If dept filter exists
			if (filters.dept.length > 0) {
				// OR logic for departments
				// { OR: [ { IS: { dept: "cpsc" } }, { IS: { dept: "math" } } ] }
				const deptConditions = filters.dept.map((d) => ({ IS: { dept: d } }));
				conditions.push({ OR: deptConditions });
			}

			if (filters.yearMin !== "") {
				conditions.push({ GT: { year: Number(filters.yearMin) - 1 } });
			}
			if (filters.yearMax !== "") {
				conditions.push({ LT: { year: Number(filters.yearMax) + 1 } });
			}

			if (filters.instructor) {
				conditions.push({ IS: { instructor: `*${filters.instructor}*` } });
			}

			let whereClause: any = {};
			if (conditions.length === 1) {
				whereClause = conditions[0];
			} else if (conditions.length > 1) {
				whereClause = { AND: conditions };
			}

			const query: any = {
				WHERE: whereClause,
				OPTIONS: {
					COLUMNS: ["dept", "code", "title", "year", "instructor", "avg"],
				},
			};

			if (sortColumn) {
				query.OPTIONS.ORDER = sortColumn;
			}

			const data = await api.searchCourses(query);

			// Handle Descending Sort Client-Side (Server only does ASC based on my understanding)
			// Actually, if server supported DESC, we'd pass it in query.
			// But since we are getting ALL data, we can just reverse it locally if needed.
			if (sortDirection === "desc") {
				data.reverse();
			}

			setAllData(data);
			// Only reset page if new data length is different or filters changed?
			// Simpler to just reset to page 1 on fetch.
			setCurrentPage(1);
		} catch (err: any) {
			console.error(err);
			toast.error(err.message || "Failed to fetch data");
			setAllData([]);
		} finally {
			setLoading(false);
		}
	}, [filters, sortColumn, sortDirection]);

	// Initial fetch and fetch on changes
	useEffect(() => {
		fetchData();
	}, [fetchData]);

	const handleFilterChange = (newFilters: typeof filters) => {
		setFilters(newFilters);
	};

	const handleSort = (column: string) => {
		if (sortColumn === column) {
			// Toggle direction
			setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
		} else {
			// New column, default to descending as requested
			setSortColumn(column);
			setSortDirection("desc");
		}
	};

	const handlePageChange = (page: number) => {
		setCurrentPage(page);
	};

	// Client-side Pagination Logic
	const totalItems = allData.length;
	// Slice logic:
	// Page 1: 0 to 100
	// Page 2: 100 to 200
	const startIndex = (currentPage - 1) * pageSize;
	const endIndex = Math.min(startIndex + pageSize, totalItems);
	const paginatedData = allData.slice(startIndex, endIndex);

	return (
		<Layout
			onUploadClick={() => setIsUploadOpen(true)}
			currentView={view}
			onViewChange={setView}
		>
			<DatasetUploadModal
				isOpen={isUploadOpen}
				onClose={() => setIsUploadOpen(false)}
				onUploadComplete={() => {
					// Re-fetch data to show new courses
					fetchData();
				}}
			/>

			{view === "explorer" ? (
				<div className="space-y-6">
					<FilterControls onFilterChange={handleFilterChange} />

					<div className="bg-white rounded-lg shadow overflow-hidden">
						<DataTable
							data={paginatedData}
							columns={COLUMNS}
							sortColumn={sortColumn}
							sortDirection={sortDirection}
							onSort={handleSort}
							loading={loading}
						/>
						<Pagination
							currentPage={currentPage}
							pageSize={pageSize}
							totalItems={totalItems}
							onPageChange={handlePageChange}
							onPageSizeChange={(size) => {
								setPageSize(size);
								setCurrentPage(1);
							}}
						/>
					</div>
				</div>
			) : (
				<InsightsPage />
			)}
		</Layout>
	);
}

export default App;
