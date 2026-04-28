import { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import { ValidatedV2SearchRequest } from "../models/searchTypes";
import { TooManyResultsError, ValidationError } from "../models/errors";
import { SearchService } from "./searchService";

const { OK, BAD_REQUEST } = StatusCodes;
const PAYLOAD_TOO_LARGE = 413;

export function createSearchController(searchService: SearchService) {
	return {
		async handleSearch(req: Request, res: Response): Promise<Response | void> {
			try {
				const searchRequest = (res.locals as any).v2SearchRequest as ValidatedV2SearchRequest;
				const results = await searchService.search(searchRequest.kind, searchRequest.query);
				return res.status(OK).json(results);
			} catch (error) {
				if (error instanceof ValidationError) {
					return res.status(BAD_REQUEST).json({
						error: "Invalid query",
						message: error.message,
					});
				}
				if (error instanceof TooManyResultsError) {
					return res.status(PAYLOAD_TOO_LARGE).json({
						error: "Too many results",
						message: `Query would return more than ${error.limit} results`,
						limit: error.limit,
					});
				}
				return res.status(BAD_REQUEST).json({
					error: "Invalid query",
					message: "Failed to process query",
				});
			}
		},
	};
}
