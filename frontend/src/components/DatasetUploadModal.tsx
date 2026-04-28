import React, { useState, useRef } from "react";
import { useDatasetUpload } from "../hooks/useDatasetUpload";
import { toast } from "sonner";

interface DatasetUploadModalProps {
	isOpen: boolean;
	onClose: () => void;
	onUploadComplete: () => void;
}

export const DatasetUploadModal: React.FC<DatasetUploadModalProps> = ({ isOpen, onClose, onUploadComplete }) => {
	const [file, setFile] = useState<File | null>(null);
	const [kind, setKind] = useState<"course_offerings" | "facilities">("course_offerings");
	const fileInputRef = useRef<HTMLInputElement>(null);
	const { uploading, error, result, uploadDataset, reset } = useDatasetUpload();

	if (!isOpen) return null;

	const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
		if (e.target.files && e.target.files[0]) {
			setFile(e.target.files[0]);
		}
	};

	const handleUpload = async () => {
		if (!file) {
			toast.error("Please select a file first");
			return;
		}

		try {
			await uploadDataset(file, kind);
			// Success is handled by displaying result stats in the modal
			toast.success("Dataset processing complete");
		} catch (err) {
			// Error is handled by displaying error message in the modal
			toast.error("Dataset processing failed");
		}
	};

	const handleClose = () => {
		reset();
		setFile(null);
		onClose();
		if (result) {
			onUploadComplete();
		}
	};

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
			<div className="bg-white rounded-lg shadow-xl w-full max-w-md p-6 relative">
				<h2 className="text-xl font-semibold mb-4 text-gray-800">Upload Dataset</h2>

				{!uploading && !result && !error && (
					<div className="space-y-4">
						{/* Dataset Kind Selector */}
						<div>
							<label className="block text-sm font-medium text-gray-700 mb-1">Dataset Type</label>
							<div className="flex gap-2">
								<button
									onClick={() => setKind("course_offerings")}
									className={`flex-1 px-4 py-2.5 text-sm font-medium rounded-lg border-2 transition-all duration-200 ${
										kind === "course_offerings"
											? "border-blue-600 bg-blue-50 text-blue-700"
											: "border-gray-200 bg-white text-gray-500 hover:border-gray-300"
									}`}
								>
									📚 Course Offerings
								</button>
								<button
									onClick={() => setKind("facilities")}
									className={`flex-1 px-4 py-2.5 text-sm font-medium rounded-lg border-2 transition-all duration-200 ${
										kind === "facilities"
											? "border-purple-600 bg-purple-50 text-purple-700"
											: "border-gray-200 bg-white text-gray-500 hover:border-gray-300"
									}`}
								>
									🏢 Facilities
								</button>
							</div>
						</div>

						<div
							className="border-2 border-dashed border-gray-300 rounded-lg p-8 text-center hover:border-blue-500 transition-colors cursor-pointer"
							onClick={() => fileInputRef.current?.click()}
						>
							<input type="file" ref={fileInputRef} onChange={handleFileChange} accept=".zip" className="hidden" />
							<p className="text-gray-600">{file ? file.name : "Click to select a .zip file"}</p>
						</div>

						<div className="flex justify-end space-x-3">
							<button onClick={handleClose} className="px-4 py-2 text-gray-600 hover:text-gray-800 transition-colors">
								Cancel
							</button>
							<button
								onClick={handleUpload}
								disabled={!file}
								className={`px-4 py-2 rounded-md text-white transition-colors ${
									file ? "bg-blue-600 hover:bg-blue-700" : "bg-gray-400 cursor-not-allowed"
								}`}
							>
								Upload
							</button>
						</div>
					</div>
				)}

				{uploading && (
					<div className="flex flex-col items-center justify-center py-8 space-y-4">
						<div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
						<p className="text-gray-600 font-medium">Processing dataset...</p>
						<p className="text-sm text-gray-400">This may take a moment</p>
					</div>
				)}

				{result && (
					<div className="space-y-4">
						<div className="bg-green-50 border border-green-200 rounded-md p-4">
							<h3 className="text-green-800 font-medium mb-2">Processing Complete</h3>
							<p className="text-sm text-green-700">{result.message}</p>
						</div>
						<div className="flex justify-end">
							<button
								onClick={handleClose}
								className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
							>
								Close
							</button>
						</div>
					</div>
				)}

				{error && !uploading && (
					<div className="space-y-4">
						<div className="bg-red-50 border border-red-200 rounded-md p-4">
							<h3 className="text-red-800 font-medium mb-2">Processing Failed</h3>
							<p className="text-sm text-red-700">{error}</p>
						</div>
						<div className="flex justify-end space-x-3">
							<button
								onClick={() => {
									reset();
								}} // Allow trying again
								className="px-4 py-2 text-gray-600 hover:text-gray-800 transition-colors"
							>
								Try Again
							</button>
							<button
								onClick={handleClose}
								className="px-4 py-2 bg-gray-200 text-gray-800 rounded-md hover:bg-gray-300 transition-colors"
							>
								Close
							</button>
						</div>
					</div>
				)}
			</div>
		</div>
	);
};
