import React from "react";
import type { SectionData } from "../types";

interface Column {
	key: keyof SectionData;
	label: string;
	sortable?: boolean;
}

interface DataTableProps {
	data: SectionData[];
	columns: Column[];
	sortColumn: string | null;
	sortDirection: "asc" | "desc";
	onSort: (column: string) => void;
	loading: boolean;
}

export const DataTable: React.FC<DataTableProps> = ({ data, columns, sortColumn, sortDirection, onSort, loading }) => {
	return (
		<div className="overflow-x-auto shadow-sm ring-1 ring-black ring-opacity-5 rounded-lg">
			<table className="min-w-full divide-y divide-gray-300">
				<thead className="bg-gray-50">
					<tr>
						{columns.map((col) => (
							<th
								key={col.key as string}
								scope="col"
								className={`px-3 py-3.5 text-left text-sm font-semibold text-gray-900 ${
									col.sortable ? "cursor-pointer hover:bg-gray-100" : ""
								}`}
								onClick={() => col.sortable && onSort(col.key as string)}
							>
								<div className="flex items-center space-x-1">
									<span>{col.label}</span>
									{col.sortable && sortColumn === col.key && (
										<span className="text-gray-500">{sortDirection === "asc" ? "▲" : "▼"}</span>
									)}
								</div>
							</th>
						))}
					</tr>
				</thead>
				<tbody className="divide-y divide-gray-200 bg-white">
					{loading ? (
						<tr>
							<td colSpan={columns.length} className="px-3 py-4 text-sm text-gray-500 text-center h-32">
								<div className="flex justify-center items-center h-full">
									<div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
								</div>
							</td>
						</tr>
					) : data.length === 0 ? (
						<tr>
							<td colSpan={columns.length} className="px-3 py-4 text-sm text-gray-500 text-center h-32">
								No results found
							</td>
						</tr>
					) : (
						data.map((row) => (
							<tr key={row.id}>
								{columns.map((col) => (
									<td
										key={`${row.id}-${col.key as string}`}
										className="whitespace-nowrap px-3 py-4 text-sm text-gray-500"
									>
										{row[col.key]}
									</td>
								))}
							</tr>
						))
					)}
				</tbody>
			</table>
		</div>
	);
};
