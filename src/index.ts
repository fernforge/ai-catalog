/**
 * ai-catalog — build, validate, discover, and resolve ai-catalog.json files
 * for the Agentic Resource Discovery (ARD) spec.
 *
 * @packageDocumentation
 */

export * from "./types.js";
export { parseAirUrn, isAirUrn, buildAirUrn, identifierTail } from "./urn.js";
export {
  validateCatalog,
  assertValidCatalog,
  type ValidationIssue,
  type ValidationResult,
} from "./validate.js";
export { CatalogBuilder, defineCatalog } from "./builder.js";
export {
  discover,
  fetchCatalog,
  resolveCatalog,
  resolveDisplayName,
  selectLatest,
  parseLinkHeader,
  parseHtmlLink,
  type DiscoverOptions,
  type DiscoverResult,
  type ResolveOptions,
  type ResolvedEntry,
} from "./resolve.js";
