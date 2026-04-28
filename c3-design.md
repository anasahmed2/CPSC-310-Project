# C3 Design Document

## Declared Graded Area

**`v2/search`** - query validation, execution, and transformation.

We chose this area because it is the most logic-dense vertical slice in the codebase: it spans validation middleware, query parsing, recursive filter evaluation, aggregation/transformation, sorting, and data access, making it the strongest candidate to demonstrate clean separation across all four architectural layers.

---

## Architecture Overview

The v2/search feature is structured as a complete vertical slice following the layered architecture pattern:

```
src/
  App.ts                          ← Route registration (thin) + all non-search code (unchanged)
  models/
    errors.ts                     ← Domain error classes (TooManyResultsError, ValidationError)
    searchTypes.ts                ← Domain models, field constants, utility functions
  search/
    searchController.ts           ← HTTP-only: reads request, calls service, maps errors to status codes
    searchService.ts              ← Pure business logic: validates query, filters, groups, aggregates, sorts
    searchValidation.ts           ← Middleware: HTTP body shape validation only
    queryParser.ts                ← Domain query parser: parseV2Query + filter validation (no Express)
    searchRepository.ts           ← Persistence abstraction over fs/data.json
```

Each layer has a single direction of dependency:

```
Route (App.ts) → Middleware (searchValidation) → Controller → Service → queryParser + Repository → fs
```

No layer references a layer above it. Express types (`Request`, `Response`) only appear in the middleware and controller, the service and repository are framework-independent.

---

## Required Design Decisions

### 1. Service → Repository Access: **Direct Imports via Factory Functions**

We use factory functions (`createSearchRepository`, `createSearchService`, `createSearchController`) composed at the route registration site in `App.ts`. The controller receives the service, the service receives the repository, and the repository receives `datadir`.

**Justification:** Factory composition gives us the testability benefits of dependency injection (each layer can be tested with a mock) without the overhead of a DI container, which would be overkill for a project with one graded feature area.

**Tradeoff:** If we needed to swap implementations at runtime (e.g., switching between file-based and database-backed persistence), a full DI container would be more flexible. With direct factory composition, swapping requires changing the composition root in `App.ts`.

### 2. Validation Strategy: **Middleware-first Validators**

Request-level validation (is `kind` present and valid? is `query` an object?) is handled by `validateV2SearchRequest` middleware that runs before the controller. Semantic query validation (are columns valid? is the filter tree well-formed?) is handled by `parseV2Query` in `queryParser.ts`, called by the service layer internally before executing the query.

**Justification:** Middleware-first validation separates HTTP-shape concerns (missing fields → 422) from domain-logic concerns (invalid query structure → `ValidationError` → 400), producing clearer error responses at the appropriate abstraction level. Keeping `parseV2Query` in the service layer (rather than the controller) ensures domain logic stays out of the HTTP layer.

**Tradeoff:** Splitting validation across middleware and a service-internal parser means a developer must check two locations to understand the full validation flow. A centralized schema registry (e.g., Zod/Joi) would co-locate all rules but would blur the line between HTTP validation and domain validation.

### 3. Domain Error Representation: **Custom Error Subclasses**

We define two domain errors: `ValidationError` (thrown when `parseV2Query` detects an invalid query) and `TooManyResultsError` (thrown when results exceed the 5000-row cap). Both extend `Error` and are thrown by the service layer. The controller catches them via `instanceof` and maps them to HTTP status codes (`ValidationError` → 400, `TooManyResultsError` → 413).

**Justification:** Custom error subclasses integrate naturally with JavaScript's `try/catch` and `instanceof` checks, making the controller's error-mapping logic readable and extensible. Adding a new domain error requires only a new class and one `instanceof` branch in the controller.

**Tradeoff:** Unlike Result-style return values (`Ok`/`Err`), thrown errors are invisible in function signatures, a caller can forget to handle them. Result types would make error paths explicit at the type level, but they add syntactic overhead and are less idiomatic in TypeScript/Express codebases.

### 4. Module Organization: **Hybrid Feature-first**

Search-specific code lives in `src/search/` (feature-first), while shared domain models live in `src/models/` (per-layer). Non-search code remains in `App.ts` unchanged.

**Justification:** Feature-first grouping keeps related files together (a developer working on search only touches `src/search/`), while `src/models/` provides a natural home for cross-cutting types and errors that may be shared if other feature areas are refactored later.

**Tradeoff:** If all four feature areas were refactored, pure per-layer organization (`src/controllers/`, `src/services/`, etc.) might be more consistent. The hybrid approach works well when only one slice is fully extracted, but could feel inconsistent if partially applied to multiple areas.

---

## Request Flow

```
Client sends POST /api/v2/search  { kind, query }
  │
  ▼
[App.ts L1689] Route: app.post("/api/v2/search", validateV2SearchRequest, searchController.handleSearch)
  │
  ▼
[searchValidation.ts] Middleware: validateV2SearchRequest
  │  • Checks body shape: kind ∈ {course_offerings, facilities}, query is object
  │  • Fails → 422 with field-level errors
  │  • Passes → stores ValidatedV2SearchRequest in res.locals, calls next()
  │
  ▼
[searchController.ts] Controller: handleSearch
  │  • Reads validated request from res.locals
  │  • Calls searchService.search(kind, rawQuery)
  │  • Success → 200 with JSON results
  │  • ValidationError → 400 "Invalid query"
  │  • TooManyResultsError → 413
  │  • Unknown error → 400 "Failed to process query"
  │
  ▼
[searchService.ts] Service: search()
  │  • Calls parseV2Query(rawQuery, kind) from queryParser.ts
  │    └─ Invalid → throws ValidationError
  │  • Calls repository.getDataStore()
  │  • Flattens records (courses→sections or buildings→rooms)
  │  • Calls executeSearch(flatRecords, query, kind)
  │    ├─ evaluateV2Filter() - recursive filter matching
  │    ├─ If TRANSFORMATIONS: group by keys → applyAggregation() (MAX/MIN/AVG/SUM/COUNT)
  │    ├─ If no TRANSFORMATIONS: project by COLUMNS
  │    ├─ Check result count ≤ 5000, else throw TooManyResultsError
  │    └─ sortResults() by ORDER
  │  • Returns results array (pure data, no HTTP)
  │
  ▼
[searchRepository.ts] Repository: getDataStore()
  │  • fs.readFile("data.json") → parse → DataStore
  │  • Returns { courses, buildings }
```

---

## Before vs After: Eliminating Duplicated Search Logic

> **Commit (initial extraction):** https://github.students.cs.ubc.ca/CPSC310-2025W-T2/project_team121/commit/2ea8e39
> **Commit (service-layer refactor):** https://github.students.cs.ubc.ca/CPSC310-2025W-T2/project_team121/commit/c668267
> **PR (initial):** https://github.students.cs.ubc.ca/CPSC310-2025W-T2/project_team121/pull/22
> **PR (service-layer):** https://github.students.cs.ubc.ca/CPSC310-2025W-T2/project_team121/pull/24

### Before

Two nearly identical functions, `handleCourseOfferingsSearch()` (136 lines) and `handleFacilitiesSearch()` (122 lines), contained **copy-pasted** aggregation, sorting, result-cap, and column-projection logic. The only difference was the data-flattening step (courses→sections vs. buildings→rooms). Both took `res: Response` as a parameter and directly wrote HTTP responses from within business logic.

```typescript
// BEFORE: Two functions with identical aggregation blocks
async function handleCourseOfferingsSearch(query: V2Query, data: DataStore, res: Response) {
    // ... 30 lines: flatten courses → sections ...
    // ... 50 lines: GROUP + APPLY aggregation (copy #1) ...
    // ... 20 lines: sorting logic (copy #1) ...
    res.status(OK).json(results);  // HTTP in business logic
}

async function handleFacilitiesSearch(query: V2Query, data: DataStore, res: Response) {
    // ... 20 lines: flatten buildings → rooms ...
    // ... 50 lines: GROUP + APPLY aggregation (copy #2, identical) ...
    // ... 20 lines: sorting logic (copy #2, identical) ...
    res.status(OK).json(results);  // HTTP in business logic
}
```

### After

One shared `executeSearch()` function handles filtering, grouping, aggregation, projection, and sorting for **both** kinds. Kind-specific flattening is isolated into `flattenCourseRecords()` and `flattenFacilityRecords()`. The service returns data; the controller handles HTTP.

```typescript
// AFTER: One shared function, kind-specific flattening separated
function executeSearch(records: Record<string, any>[], query: V2Query, kind: string): Record<string, any>[] {
    // Filter → Group → Aggregate → Project → Cap check → Sort
    // Works identically for both course_offerings and facilities
}

// Service - no Express dependency
async search(kind, query) {
    const data = await repository.getDataStore();
    const flatRecords = kind === "course_offerings"
        ? flattenCourseRecords(data)
        : flattenFacilityRecords(data);
    return executeSearch(flatRecords, query, kind);  // returns data
}

// Controller - maps to HTTP
const results = await searchService.search(kind, query);
return res.status(OK).json(results);
```

**Impact:** ~120 lines of duplicated logic eliminated. A bug fix to aggregation (e.g., AVG precision) now needs to be applied in exactly one place.

---

## Remaining Technical Debt & Future Improvements

1. **Non-search code is still monolithic.** All v1 endpoints, v2 datasets, buildings, and rooms CRUD handlers remain as inline anonymous functions inside `createApp()` in `App.ts` (~1500 lines). Applying the same layered extraction to these areas would further reduce cognitive load and merge conflicts.

2. **Pervasive `any` types remain in non-search code.** While the search service uses `Record<string, any>` (an improvement), merged records could benefit from stricter union types (`MergedCourseRecord | MergedFacilityRecord`) to catch field-name typos at compile time.

3. **No concurrency protection on file I/O.** `readData` / `writeData` perform raw `fs.readFile` / `fs.writeFile` with no locking. Simultaneous dataset uploads can race and corrupt `data.json`. A file-level mutex or write-ahead log would address this.

4. **In-memory full-dataset scan.** Every search reads the entire `data.json` from disk and iterates all records. Caching the parsed `DataStore` in the repository (invalidated on writes) would eliminate redundant disk I/O for consecutive searches.

5. **Magic numbers in non-search code.** The default pagination limit `100` is repeated across 4 separate handlers, and `1900` (the sentinel year for "overall" sections) has no named constant or comment. These are outside the graded area but should be addressed for overall code quality.
