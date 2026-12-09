// Shared caching for database-backed image routes (product photos, store
// photos, profile photos). Images are served from Postgres bytes, so every
// uncached render costs a function invocation plus a TOAST read. Responses
// carry a strong ETag derived from the row's updatedAt: revalidations hit
// the metadata-only query and answer 304 without touching the bytea column,
// and the public cache policy lets the CDN/browser hold copies between
// revalidations (stale-while-revalidate keeps serving during checks).

/** Build a strong ETag from stable row parts (id, updatedAt, content type). */
export function imageETag(
  parts: Array<string | number | bigint | null | undefined>,
): string {
  return `"${parts.map((part) => (part == null ? "" : String(part))).join(":")}"`;
}

/** Cache headers shared by all DB image responses. */
export function imageCacheHeaders(
  etag: string,
  contentType: string | null | undefined,
): Record<string, string> {
  return {
    "Content-Type": contentType || "image/jpeg",
    "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
    ETag: etag,
  };
}

/** True when the request's If-None-Match already matches this ETag. */
export function matchesImageETag(request: Request, etag: string): boolean {
  const header = request.headers.get("if-none-match");
  if (!header) return false;
  return header
    .split(",")
    .map((candidate) => candidate.trim().replace(/^W\//, ""))
    .includes(etag);
}
