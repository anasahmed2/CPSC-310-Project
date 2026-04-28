import React, { useEffect, useState } from "react";
import { api } from "../services/api";

interface FilterControlsProps {
	onFilterChange: (filters: { dept: string[]; yearMin: number | ""; yearMax: number | ""; instructor: string }) => void;
}

export const FilterControls: React.FC<FilterControlsProps> = ({ onFilterChange }) => {
	const [departments, setDepartments] = useState<string[]>([]);
	const [selectedDepts, setSelectedDepts] = useState<string[]>([]);
	const [yearMin, setYearMin] = useState<number | "">("");
	const [yearMax, setYearMax] = useState<number | "">("");
	const [instructor, setInstructor] = useState("");
	const [isDeptsOpen, setIsDeptsOpen] = useState(false);

	useEffect(() => {
		const fetchDepts = async () => {
			const depts = await api.getDepartments();
			setDepartments(depts);
		};
		fetchDepts();
	}, []);

	const handleApply = () => {
		onFilterChange({
			dept: selectedDepts,
			yearMin,
			yearMax,
			instructor,
		});
	};

	const toggleDept = (dept: string) => {
		setSelectedDepts((prev) => (prev.includes(dept) ? prev.filter((d) => d !== dept) : [...prev, dept]));
	};

	return (
		<div className="bg-white p-4 rounded-lg shadow mb-6 space-y-4">
			<div className="grid grid-cols-1 md:grid-cols-3 gap-4">
				{/* Department Filter */}
				<div className="relative">
					<label className="block text-sm font-medium text-gray-700 mb-1">Departments</label>
					<div
						className="border rounded-md px-3 py-2 cursor-pointer bg-white flex justify-between items-center"
						onClick={() => setIsDeptsOpen(!isDeptsOpen)}
					>
						<span className="truncate">
							{selectedDepts.length > 0 ? `${selectedDepts.length} selected` : "Select Departments"}
						</span>
						<svg
							className={`h-5 w-5 text-gray-400 transition-transform ${isDeptsOpen ? "rotate-180" : ""}`}
							fill="none"
							viewBox="0 0 24 24"
							stroke="currentColor"
						>
							<path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
						</svg>
					</div>

					{isDeptsOpen && (
						<div className="absolute z-10 mt-1 w-full bg-white shadow-lg max-h-60 rounded-md py-1 text-base ring-1 ring-black ring-opacity-5 overflow-auto focus:outline-none sm:text-sm">
							{departments.length === 0 ? (
								<div className="px-4 py-2 text-gray-500">No departments found</div>
							) : (
								departments.map((dept) => (
									<div
										key={dept}
										className="flex items-center px-4 py-2 hover:bg-gray-100 cursor-pointer"
										onClick={() => toggleDept(dept)}
									>
										<input
											type="checkbox"
											className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300 rounded"
											checked={selectedDepts.includes(dept)}
											readOnly
										/>
										<span className="ml-3 block truncate font-normal text-gray-900">{dept}</span>
									</div>
								))
							)}
						</div>
					)}
				</div>

				{/* Year Range Filter */}
				<div>
					<label className="block text-sm font-medium text-gray-700 mb-1">Year Range</label>
					<div className="flex items-center space-x-2">
						<input
							type="number"
							placeholder="Min"
							className="block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 sm:text-sm px-3 py-2 border"
							value={yearMin}
							onChange={(e) => setYearMin(e.target.value ? Number(e.target.value) : "")}
						/>
						<span className="text-gray-500">-</span>
						<input
							type="number"
							placeholder="Max"
							className="block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 sm:text-sm px-3 py-2 border"
							value={yearMax}
							onChange={(e) => setYearMax(e.target.value ? Number(e.target.value) : "")}
						/>
					</div>
				</div>

				{/* Instructor Filter */}
				<div>
					<label className="block text-sm font-medium text-gray-700 mb-1">Instructor (Partial Name)</label>
					<input
						type="text"
						className="block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500 sm:text-sm px-3 py-2 border"
						placeholder="e.g. Smith"
						value={instructor}
						onChange={(e) => setInstructor(e.target.value)}
					/>
				</div>
			</div>

			<div className="flex justify-end pt-2">
				<button
					onClick={handleApply}
					className="inline-flex justify-center py-2 px-4 border border-transparent shadow-sm text-sm font-medium rounded-md text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500"
				>
					Apply Filters
				</button>
			</div>
		</div>
	);
};
