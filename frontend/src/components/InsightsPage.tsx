import { useState } from "react";
import { DeptGradeChart } from "./DeptGradeChart";
import { BuildingCapacityChart } from "./BuildingCapacityChart";
import { EnrollmentTrendChart } from "./EnrollmentTrendChart";

const TABS = [
	{
		id: "dept-grades",
		label: "Department Grades",
		icon: "",
		description: "Compare average grades across departments to identify academic performance benchmarks.",
	},
	{
		id: "building-capacity",
		label: "Building Capacity",
		icon: "",
		description: "Visualize total seating capacity by building to identify space utilization patterns.",
	},
	{
		id: "enrollment-trends",
		label: "Enrollment Trends",
		icon: "",
		description: "Track enrollment trends over time by department for demand forecasting.",
	},
] as const;

type TabId = (typeof TABS)[number]["id"];

export const InsightsPage: React.FC = () => {
	const [activeTab, setActiveTab] = useState<TabId>("dept-grades");

	return (
		<div className="space-y-6">
			<div>
				<h2 className="text-2xl font-bold text-gray-900 mb-1">Data Insights</h2>
				<p className="text-gray-500 text-sm">
					Interactive visualizations for course and facility data analysis.
				</p>
			</div>

			{/* Tab Navigation */}
			<div className="flex gap-2 border-b border-gray-200 pb-0">
				{TABS.map((tab) => (
					<button
						key={tab.id}
						onClick={() => setActiveTab(tab.id)}
						className={`flex items-center gap-2 px-4 py-3 text-sm font-medium rounded-t-lg transition-all duration-200 border-b-2 -mb-px ${
							activeTab === tab.id
								? "border-blue-600 text-blue-600 bg-blue-50/50"
								: "border-transparent text-gray-500 hover:text-gray-700 hover:bg-gray-50"
						}`}
					>
						<span>{tab.icon}</span>
						{tab.label}
					</button>
				))}
			</div>

			{/* Active Tab Description */}
			<p className="text-sm text-gray-600 bg-gray-50 px-4 py-3 rounded-lg border border-gray-100">
				{TABS.find((t) => t.id === activeTab)?.description}
			</p>

			{/* Chart Container */}
			<div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6">
				{activeTab === "dept-grades" && <DeptGradeChart />}
				{activeTab === "building-capacity" && <BuildingCapacityChart />}
				{activeTab === "enrollment-trends" && <EnrollmentTrendChart />}
			</div>
		</div>
	);
};
