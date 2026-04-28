import { Request, Response, NextFunction } from "express";
import { StatusCodes } from "http-status-codes";
import {
	ValidatedV2SearchRequest,
	isPlainObject,
} from "../models/searchTypes";

const { UNPROCESSABLE_ENTITY } = StatusCodes;

export function validateV2SearchRequest(req: Request, res: Response, next: NextFunction): Response | void {
	const body = req.body;
	const fields: any = {};

	if (!body || typeof body !== "object" || Array.isArray(body)) {
		return res.status(UNPROCESSABLE_ENTITY).json({
			error: "Validation failed",
			fields: {
				kind: "required but missing",
				query: "required but missing",
			},
		});
	}

	const kind = body.kind;
	if (!kind) {
		fields.kind = "required but missing";
	} else if (kind !== "course_offerings" && kind !== "facilities") {
		fields.kind = "expected to be course_offerings or facilities";
	}

	const queryObj = body.query;
	if (queryObj === undefined) {
		fields.query = "required but missing";
	} else if (!queryObj || typeof queryObj !== "object" || Array.isArray(queryObj)) {
		fields.query = "expected an object";
	}

	if (Object.keys(fields).length > 0) {
		return res.status(UNPROCESSABLE_ENTITY).json({
			error: "Validation failed",
			fields,
		});
	}

	(res.locals as any).v2SearchRequest = {
		kind,
		query: queryObj,
	} satisfies ValidatedV2SearchRequest;

	next();
}
