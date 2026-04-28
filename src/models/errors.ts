export class TooManyResultsError extends Error {
	public readonly limit: number;

	constructor(limit: number) {
		super(`Query would return more than ${limit} results`);
		this.name = "TooManyResultsError";
		this.limit = limit;
	}
}

export class ValidationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ValidationError";
	}
}

