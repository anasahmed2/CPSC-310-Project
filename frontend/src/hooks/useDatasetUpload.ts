import { useState } from "react";
import { api } from "../services/api";
import type { DatasetJob } from "../types";

interface UseDatasetUploadReturn {
	uploading: boolean;
	error: string | null;
	result: DatasetJob | null;
	uploadDataset: (file: File, kind?: string) => Promise<void>;
	reset: () => void;
}

export const useDatasetUpload = (): UseDatasetUploadReturn => {
	const [uploading, setUploading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [result, setResult] = useState<DatasetJob | null>(null);

	const uploadDataset = async (file: File, kind: string = "course_offerings") => {
		setUploading(true);
		setError(null);
		setResult(null);

		try {
			// 1. Initiate upload
			const initialJob = await api.uploadDataset(file, kind);
			const jobId = initialJob.id;

			// 2. Poll for completion (blocking)
			while (true) {
				// Wait 1 second before polling
				await new Promise((resolve) => setTimeout(resolve, 1000));

				const jobStatus = await api.getJobStatus(jobId);

				if (jobStatus.status === "completed") {
					setResult(jobStatus);
					break;
				}

				if (jobStatus.status === "failed") {
					throw new Error(jobStatus.message || "Processing failed");
				}

				// If still processing, continue loop
			}
		} catch (err: any) {
			setError(err.message || "An unexpected error occurred");
		} finally {
			setUploading(false);
		}
	};

	const reset = () => {
		setResult(null);
		setError(null);
		setUploading(false);
	};

	return { uploading, error, result, uploadDataset, reset };
};
