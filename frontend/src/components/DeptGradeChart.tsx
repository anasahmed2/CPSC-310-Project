import { useState, useEffect, useMemo } from "react";
import { Bar } from "react-chartjs-2";
import {
	Chart as ChartJS,
	CategoryScale,
	LinearScale,
	BarElement,
	Title,
	Tooltip,
	Legend,
} from "chart.js";
import { api } from "../services/api";

ChartJS.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend);

interface DeptAvg {
	dept: string;
	avgGrade: number;
	sectionCount: number;
}

export const DeptGradeChart: React.FC = () => {
	const [data, setData] = useState<DeptAvg[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [topN, setTopN] = useState(15);
	const [sortBy, setSortBy] = useState<"grade" | "name">("grade");

	useEffect(() => {
		const fetchData = async () => {
			setLoading(true);
			setError(null);
			try {
				// Server-side aggregation: GROUP by dept, compute AVG(avg) and COUNT(dept)
				const results = await api.searchV2("course_offerings", {
					WHERE: {},
					OPTIONS: {
						COLUMNS: ["dept", "avgGrade", "sectionCount"],
					},
					TRANSFORMATIONS: {
						GROUP: ["dept"],
						APPLY: [
							{ avgGrade: { AVG: "avg" } },
							{ sectionCount: { COUNT: "dept" } },
						],
					},
				});

				const aggregated: DeptAvg[] = results.map((row: any) => ({
					dept: row.dept.toUpperCase(),
					avgGrade: row.avgGrade,
					sectionCount: row.sectionCount,
				}));

				setData(aggregated);
			} catch (err: any) {
				setError(err.message || "Failed to load data");
			} finally {
				setLoading(false);
			}
		};
		fetchData();
	}, []);

	const sortedData = useMemo(() => {
		const sorted = [...data];
		if (sortBy === "grade") {
			sorted.sort((a, b) => b.avgGrade - a.avgGrade);
		} else {
			sorted.sort((a, b) => a.dept.localeCompare(b.dept));
		}
		return sorted.slice(0, topN);
	}, [data, topN, sortBy]);

	const chartData = useMemo(
		() => ({
			labels: sortedData.map((d) => d.dept),
			datasets: [
				{
					label: "Average Grade",
					data: sortedData.map((d) => d.avgGrade),
					backgroundColor: sortedData.map((d) => {
						if (d.avgGrade >= 80) return "rgba(34, 197, 94, 0.7)";
						if (d.avgGrade >= 70) return "rgba(59, 130, 246, 0.7)";
						if (d.avgGrade >= 60) return "rgba(251, 191, 36, 0.7)";
						return "rgba(239, 68, 68, 0.7)";
					}),
					borderColor: sortedData.map((d) => {
						if (d.avgGrade >= 80) return "rgb(34, 197, 94)";
						if (d.avgGrade >= 70) return "rgb(59, 130, 246)";
						if (d.avgGrade >= 60) return "rgb(251, 191, 36)";
						return "rgb(239, 68, 68)";
					}),
					borderWidth: 1,
					borderRadius: 6,
				},
			],
		}),
		[sortedData]
	);

	const options = {
		responsive: true,
		maintainAspectRatio: false,
		plugins: {
			legend: { display: false },
			title: {
				display: true,
				text: "Average Grade by Department",
				font: { size: 18, weight: "bold" as const },
				padding: { bottom: 20 },
			},
			tooltip: {
				callbacks: {
					afterLabel: (ctx: any) => {
						const d = sortedData[ctx.dataIndex];
						return `Sections: ${d.sectionCount}`;
					},
				},
			},
		},
		scales: {
			y: {
				beginAtZero: false,
				min: 50,
				max: 100,
				title: { display: true, text: "Average Grade (%)", font: { size: 13 } },
				grid: { color: "rgba(0,0,0,0.06)" },
			},
			x: {
				title: { display: true, text: "Department", font: { size: 13 } },
				grid: { display: false },
			},
		},
		animation: {
			duration: 800,
			easing: "easeOutQuart" as const,
		},
	};

	if (loading) {
		return (
			<div className="flex items-center justify-center h-96">
				<div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600" />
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
			<div className="flex flex-wrap gap-4 mb-6 items-center">
				<label className="flex items-center gap-2 text-sm text-gray-600">
					Show top
					<select
						value={topN}
						onChange={(e) => setTopN(Number(e.target.value))}
						className="border border-gray-300 rounded-md px-2 py-1 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
					>
						{[10, 15, 20, 30, 50].map((n) => (
							<option key={n} value={n}>
								{n}
							</option>
						))}
					</select>
					departments
				</label>
				<label className="flex items-center gap-2 text-sm text-gray-600">
					Sort by
					<select
						value={sortBy}
						onChange={(e) => setSortBy(e.target.value as "grade" | "name")}
						className="border border-gray-300 rounded-md px-2 py-1 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
					>
						<option value="grade">Highest Grade</option>
						<option value="name">Name (A-Z)</option>
					</select>
				</label>
			</div>

			<div className="flex gap-3 mb-4 text-xs">
				<span className="flex items-center gap-1">
					<span className="w-3 h-3 rounded-sm inline-block" style={{ background: "rgba(34,197,94,0.7)" }} /> 80+
				</span>
				<span className="flex items-center gap-1">
					<span className="w-3 h-3 rounded-sm inline-block" style={{ background: "rgba(59,130,246,0.7)" }} /> 70–79
				</span>
				<span className="flex items-center gap-1">
					<span className="w-3 h-3 rounded-sm inline-block" style={{ background: "rgba(251,191,36,0.7)" }} /> 60–69
				</span>
				<span className="flex items-center gap-1">
					<span className="w-3 h-3 rounded-sm inline-block" style={{ background: "rgba(239,68,68,0.7)" }} /> &lt;60
				</span>
			</div>

			<div style={{ height: "450px" }}>
				<Bar data={chartData} options={options} />
			</div>

			<p className="mt-4 text-xs text-gray-500 italic">
				Hover over bars for details. Color indicates grade range. Based on {data.length} departments.
			</p>
		</div>
	);
};
