import { useState, useEffect, useMemo } from "react";
import { Line } from "react-chartjs-2";
import {
	Chart as ChartJS,
	CategoryScale,
	LinearScale,
	PointElement,
	LineElement,
	Title,
	Tooltip,
	Legend,
	Filler,
} from "chart.js";
import { api } from "../services/api";

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend, Filler);

const DEPT_COLORS = [
	{ bg: "rgba(59, 130, 246, 0.15)", border: "rgb(59, 130, 246)" },
	{ bg: "rgba(239, 68, 68, 0.15)", border: "rgb(239, 68, 68)" },
	{ bg: "rgba(34, 197, 94, 0.15)", border: "rgb(34, 197, 94)" },
	{ bg: "rgba(168, 85, 247, 0.15)", border: "rgb(168, 85, 247)" },
	{ bg: "rgba(251, 191, 36, 0.15)", border: "rgb(251, 191, 36)" },
	{ bg: "rgba(236, 72, 153, 0.15)", border: "rgb(236, 72, 153)" },
	{ bg: "rgba(20, 184, 166, 0.15)", border: "rgb(20, 184, 166)" },
	{ bg: "rgba(249, 115, 22, 0.15)", border: "rgb(249, 115, 22)" },
];

interface YearDeptData {
	[year: number]: { [dept: string]: number };
}

export const EnrollmentTrendChart: React.FC = () => {
	const [rawData, setRawData] = useState<any[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [selectedDepts, setSelectedDepts] = useState<string[]>([]);
	const [availableDepts, setAvailableDepts] = useState<string[]>([]);

	useEffect(() => {
		const fetchData = async () => {
			setLoading(true);
			setError(null);
			try {
				// Server-side aggregation: GROUP by dept+year, SUM pass/fail/audit
				const results = await api.searchV2("course_offerings", {
					WHERE: { GT: { year: 1900 } },
					OPTIONS: {
						COLUMNS: ["dept", "year", "totalPass", "totalFail", "totalAudit"],
					},
					TRANSFORMATIONS: {
						GROUP: ["dept", "year"],
						APPLY: [
							{ totalPass: { SUM: "pass" } },
							{ totalFail: { SUM: "fail" } },
							{ totalAudit: { SUM: "audit" } },
						],
					},
				});

				setRawData(results);

				// Find top departments by total enrollment
				const deptTotals: Record<string, number> = {};
				for (const row of results) {
					const dept = row.dept.toUpperCase();
					const enrollment = (row.totalPass || 0) + (row.totalFail || 0) + (row.totalAudit || 0);
					deptTotals[dept] = (deptTotals[dept] || 0) + enrollment;
				}

				const sortedDepts = Object.entries(deptTotals)
					.sort(([, a], [, b]) => b - a)
					.map(([dept]) => dept);

				setAvailableDepts(sortedDepts);
				setSelectedDepts(sortedDepts.slice(0, 5));
			} catch (err: any) {
				setError(err.message || "Failed to load data");
			} finally {
				setLoading(false);
			}
		};
		fetchData();
	}, []);

	const { years, yearDeptData } = useMemo(() => {
		const yd: YearDeptData = {};
		for (const row of rawData) {
			const year = row.year;
			const dept = row.dept.toUpperCase();
			if (!selectedDepts.includes(dept)) continue;
			if (year < 1990 || year > 2025) continue;

			if (!yd[year]) yd[year] = {};
			const enrollment = (row.totalPass || 0) + (row.totalFail || 0) + (row.totalAudit || 0);
			yd[year][dept] = (yd[year][dept] || 0) + enrollment;
		}

		const sortedYears = Object.keys(yd)
			.map(Number)
			.sort((a, b) => a - b);
		return { years: sortedYears, yearDeptData: yd };
	}, [rawData, selectedDepts]);

	const chartData = useMemo(
		() => ({
			labels: years.map(String),
			datasets: selectedDepts.map((dept, i) => {
				const color = DEPT_COLORS[i % DEPT_COLORS.length];
				return {
					label: dept,
					data: years.map((y) => yearDeptData[y]?.[dept] || 0),
					borderColor: color.border,
					backgroundColor: color.bg,
					fill: false,
					tension: 0.3,
					pointRadius: 3,
					pointHoverRadius: 7,
					borderWidth: 2,
				};
			}),
		}),
		[years, yearDeptData, selectedDepts]
	);

	const options = {
		responsive: true,
		maintainAspectRatio: false,
		interaction: {
			mode: "index" as const,
			intersect: false,
		},
		plugins: {
			title: {
				display: true,
				text: "Enrollment Trends Over Time by Department",
				font: { size: 18, weight: "bold" as const },
				padding: { bottom: 20 },
			},
			legend: {
				position: "top" as const,
				labels: {
					usePointStyle: true,
					padding: 16,
				},
			},
			tooltip: {
				callbacks: {
					label: (ctx: any) =>
						` ${ctx.dataset.label}: ${ctx.parsed.y.toLocaleString()} students`,
				},
			},
		},
		scales: {
			y: {
				beginAtZero: true,
				title: { display: true, text: "Total Enrollment (Pass + Fail + Audit)", font: { size: 13 } },
				grid: { color: "rgba(0,0,0,0.06)" },
				ticks: {
					callback: (val: any) => {
						if (val >= 1000) return `${(val / 1000).toFixed(0)}k`;
						return val;
					},
				},
			},
			x: {
				title: { display: true, text: "Year", font: { size: 13 } },
				grid: { display: false },
			},
		},
		animation: {
			duration: 1000,
			easing: "easeOutQuart" as const,
		},
	};

	const toggleDept = (dept: string) => {
		setSelectedDepts((prev) => {
			if (prev.includes(dept)) {
				return prev.filter((d) => d !== dept);
			}
			if (prev.length >= 8) return prev; // max 8 lines
			return [...prev, dept];
		});
	};

	if (loading) {
		return (
			<div className="flex items-center justify-center h-96">
				<div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600" />
			</div>
		);
	}

	if (error) {
		return (
			<div className="flex items-center justify-center h-96 text-red-500">
				<p>{error}</p>
			</div>
		);
	}

	return (
		<div>
			<div className="mb-6">
				<p className="text-sm text-gray-600 mb-2">Select departments to compare (max 8):</p>
				<div className="flex flex-wrap gap-2 max-h-24 overflow-y-auto">
					{availableDepts.slice(0, 30).map((dept) => (
						<button
							key={dept}
							onClick={() => toggleDept(dept)}
							className={`px-3 py-1 text-xs rounded-full border transition-all duration-200 ${
								selectedDepts.includes(dept)
									? "bg-blue-600 text-white border-blue-600 shadow-sm"
									: "bg-white text-gray-600 border-gray-300 hover:border-blue-400 hover:text-blue-600"
							}`}
						>
							{dept}
						</button>
					))}
				</div>
			</div>

			<div style={{ height: "450px" }}>
				<Line data={chartData} options={options} />
			</div>

			<p className="mt-4 text-xs text-gray-500 italic">
				Hover over points for details. Click legend items to toggle. "Overall" sections (year 1900) are excluded.
			</p>
		</div>
	);
};
