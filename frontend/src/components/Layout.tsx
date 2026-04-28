import React from "react";
import { Toaster } from "sonner";

interface LayoutProps {
	children: React.ReactNode;
	onUploadClick: () => void;
	currentView: "explorer" | "insights";
	onViewChange: (view: "explorer" | "insights") => void;
}

export const Layout: React.FC<LayoutProps> = ({ children, onUploadClick, currentView, onViewChange }) => {
	return (
		<div className="min-h-screen bg-gray-50 flex flex-col">
			<Toaster position="top-right" richColors />

			<header className="bg-white shadow-sm sticky top-0 z-10">
				<div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex justify-between items-center">
					<div className="flex items-center space-x-3">
						<div className="bg-blue-600 p-2 rounded-lg">
							<svg className="h-6 w-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
								<path
									strokeLinecap="round"
									strokeLinejoin="round"
									strokeWidth={2}
									d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
								/>
							</svg>
						</div>
						<h1 className="text-xl font-bold text-gray-900">InsightUBC</h1>
					</div>

					<div className="flex items-center space-x-2">
						{/* View Toggle */}
						<div className="flex bg-gray-100 rounded-lg p-1">
							<button
								onClick={() => onViewChange("explorer")}
								className={`px-4 py-2 text-sm font-medium rounded-md transition-all duration-200 ${
									currentView === "explorer"
										? "bg-white text-blue-600 shadow-sm"
										: "text-gray-500 hover:text-gray-700"
								}`}
							>
								<span className="flex items-center gap-1.5">
									<svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
										<path
											strokeLinecap="round"
											strokeLinejoin="round"
											strokeWidth={2}
											d="M3 10h18M3 6h18M3 14h18M3 18h18"
										/>
									</svg>
									Explorer
								</span>
							</button>
							<button
								onClick={() => onViewChange("insights")}
								className={`px-4 py-2 text-sm font-medium rounded-md transition-all duration-200 ${
									currentView === "insights"
										? "bg-white text-blue-600 shadow-sm"
										: "text-gray-500 hover:text-gray-700"
								}`}
							>
								<span className="flex items-center gap-1.5">
									<svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
										<path
											strokeLinecap="round"
											strokeLinejoin="round"
											strokeWidth={2}
											d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
										/>
									</svg>
									Insights
								</span>
							</button>
						</div>

						<button
							onClick={onUploadClick}
							className="inline-flex items-center px-4 py-2 border border-transparent text-sm font-medium rounded-md shadow-sm text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500"
						>
							<svg className="-ml-1 mr-2 h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
								<path
									strokeLinecap="round"
									strokeLinejoin="round"
									strokeWidth={2}
									d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
								/>
							</svg>
							Upload Dataset
						</button>
					</div>
				</div>
			</header>

			<main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">{children}</main>

			<footer className="bg-white border-t mt-auto">
				<div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
					<p className="text-center text-sm text-gray-500">
						&copy; {new Date().getFullYear()} InsightUBC. All rights reserved.
					</p>
				</div>
			</footer>
		</div>
	);
};
