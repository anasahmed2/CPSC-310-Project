import { useState, useEffect, useMemo } from "react";
import { Doughnut } from "react-chartjs-2";
import { Chart as ChartJS, ArcElement, Title, Tooltip, Legend } from "chart.js";
import { api } from "../services/api";

ChartJS.register(ArcElement, Title, Tooltip, Legend);

interface BuildingSeats {
	building: string;
	totalSeats: number;
}

const COLORS = [
	"rgba(59, 130, 246, 0.75)",
	"rgba(34, 197, 94, 0.75)",
	"rgba(251, 191, 36, 0.75)",
	"rgba(239, 68, 68, 0.75)",
	"rgba(168, 85, 247, 0.75)",
	"rgba(236, 72, 153, 0.75)",
	"rgba(20, 184, 166, 0.75)",
	"rgba(249, 115, 22, 0.75)",
	"rgba(99, 102, 241, 0.75)",
	"rgba(16, 185, 129, 0.75)",
	"rgba(245, 158, 11, 0.75)",
	"rgba(220, 38, 38, 0.75)",
	"rgba(139, 92, 246, 0.75)",
	"rgba(219, 39, 119, 0.75)",
	"rgba(13, 148, 136, 0.75)",
];

const BORDER_COLORS = COLORS.map((c) => c.replace("0.75", "1"));

export const BuildingCapacityChart: React.FC = () => {
	const [data, setData] = useState<BuildingSeats[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [topN, setTopN] = useState(12);

	useEffect(() => {
		const fetchData = async () => {
			setLoading(true);
			setError(null);
			try {
				const results = await api.searchV2("facilities", {
					WHERE: {},
					OPTIONS: {
						COLUMNS: ["building", "totalSeats"],
						ORDER: { dir: "DOWN", keys: ["totalSeats"] },
					},
					TRANSFORMATIONS: {
						GROUP: ["building"],
						APPLY: [{ totalSeats: { SUM: "seats" } }],
					},
				});

				setData(
					results.map((r: any) => ({
						building: r.building,
						totalSeats: r.totalSeats,
					}))
				);
			} catch (err: any) {
				setError(err.message || "Failed to load data");
			} finally {
				setLoading(false);
			}
		};
		fetchData();
	}, []);

	const displayData = useMemo(() => {
		const top = data.slice(0, topN);
		if (data.length > topN) {
			const othersTotal = data.slice(topN).reduce((sum, d) => sum + d.totalSeats, 0);
			top.push({ building: "Others", totalSeats: othersTotal });
		}
		return top;
	}, [data, topN]);

	const grandTotal = useMemo(() => data.reduce((sum, d) => sum + d.totalSeats, 0), [data]);

	const chartData = useMemo(
		() => ({
			labels: displayData.map((d) => d.building),
			datasets: [
				{
					data: displayData.map((d) => d.totalSeats),
					backgroundColor: displayData.map((_, i) => COLORS[i % COLORS.length]),
					borderColor: displayData.map((_, i) => BORDER_COLORS[i % BORDER_COLORS.length]),
					borderWidth: 2,
					hoverOffset: 12,
				},
			],
		}),
		[displayData]
	);

	const options = {
		responsive: true,
		maintainAspectRatio: false,
		plugins: {
			title: {
				display: true,
				text: "Total Seating Capacity by Building",
				font: { size: 18, weight: "bold" as const },
				padding: { bottom: 10 },
			},
			legend: {
				position: "right" as const,
				labels: {
					boxWidth: 14,
					padding: 10,
					font: { size: 11 },
				},
			},
			tooltip: {
				callbacks: {
					label: (ctx: any) => {
						const val = ctx.parsed;
						const pct = ((val / grandTotal) * 100).toFixed(1);
						return ` ${ctx.label}: ${val.toLocaleString()} seats (${pct}%)`;
					},
				},
			},
		},
		animation: {
			animateScale: true,
			animateRotate: true,
			duration: 1000,
		},
	};

	if (loading) {
		return (
			<div className="flex items-center justify-center h-96">
				<div className="animate-spin rounded-full h-12 w-12 border-b-2 border-purple-600" />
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
						className="border border-gray-300 rounded-md px-2 py-1 text-sm focus:ring-2 focus:ring-purple-500 focus:border-purple-500"
					>
						{[5, 8, 10, 12, 15, 20].map((n) => (
							<option key={n} value={n}>
								{n}
							</option>
						))}
					</select>
					buildings (remaining grouped as "Others")
				</label>
				<span className="text-sm text-gray-500">
					Total: <strong>{grandTotal.toLocaleString()}</strong> seats across <strong>{data.length}</strong> buildings
				</span>
			</div>

			<div style={{ height: "450px" }}>
				<Doughnut data={chartData} options={options} />
			</div>

			<p className="mt-4 text-xs text-gray-500 italic">
				Click legend items to show/hide buildings. Hover over segments for details.
			</p>
		</div>
	);
};
