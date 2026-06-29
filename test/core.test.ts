import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseAirUrn,
  isAirUrn,
  buildAirUrn,
  identifierTail,
  validateCatalog,
  CatalogBuilder,
  resolveDisplayName,
  selectLatest,
  parseLinkHeader,
  parseHtmlLink,
  resolveCatalog,
  KnownType,
} from "../dist/index.js";
import type { AiCatalog } from "../dist/index.js";

test("parseAirUrn splits publisher / namespace / name", () => {
  assert.deepEqual(parseAirUrn("urn:air:example.com:mcp:weather"), {
    publisher: "example.com",
    namespace: "mcp",
    name: "weather",
  });
  assert.deepEqual(parseAirUrn("urn:air:acme.com:finance:agent:research"), {
    publisher: "acme.com",
    namespace: "finance:agent",
    name: "research",
  });
  assert.equal(parseAirUrn("urn:other:x:y:z"), null);
  assert.equal(parseAirUrn("not-a-urn"), null);
});

test("isAirUrn / buildAirUrn round-trip", () => {
  const urn = buildAirUrn("example.com", ["finance", "agent"], "research");
  assert.equal(urn, "urn:air:example.com:finance:agent:research");
  assert.ok(isAirUrn(urn));
  assert.throws(() => buildAirUrn("", "mcp", "x"));
  assert.throws(() => buildAirUrn("ex.com", "ns", "bad name"));
});

test("identifierTail returns trailing segment", () => {
  assert.equal(identifierTail("urn:air:example.com:mcp:weather"), "weather");
  assert.equal(identifierTail("https://x.com/a/b/c"), "c");
});

test("validateCatalog accepts a minimal valid catalog", () => {
  const cat: AiCatalog = {
    specVersion: "1.0",
    entries: [
      {
        identifier: "urn:air:example.com:mcp:weather",
        type: KnownType.McpServerCard,
        url: "https://example.com/mcp/weather.json",
      },
    ],
  };
  const r = validateCatalog(cat);
  assert.equal(r.valid, true, JSON.stringify(r.errors));
  assert.equal(r.warnings.length, 0);
});

test("validateCatalog flags missing required members", () => {
  const r = validateCatalog({ entries: "nope" });
  assert.equal(r.valid, false);
  assert.ok(r.errors.some((e) => e.path === "/specVersion"));
  assert.ok(r.errors.some((e) => e.path === "/entries"));
});

test("validateCatalog enforces exactly-one-of url/data", () => {
  const both = validateCatalog({
    specVersion: "1.0",
    entries: [{ identifier: "urn:air:x.com:a:b", type: KnownType.A2aAgentCard, url: "u", data: {} }],
  });
  assert.ok(both.errors.some((e) => /exactly one/.test(e.message)));

  const neither = validateCatalog({
    specVersion: "1.0",
    entries: [{ identifier: "urn:air:x.com:a:b", type: KnownType.A2aAgentCard }],
  });
  assert.ok(neither.errors.some((e) => /exactly one/.test(e.message)));
});

test("validateCatalog detects duplicate identifiers and allows distinct versions", () => {
  const dup = validateCatalog({
    specVersion: "1.0",
    entries: [
      { identifier: "urn:air:x.com:a:b", type: KnownType.A2aAgentCard, url: "u1" },
      { identifier: "urn:air:x.com:a:b", type: KnownType.A2aAgentCard, url: "u2" },
    ],
  });
  assert.ok(dup.errors.some((e) => /duplicate identifier/.test(e.message)));

  const versioned = validateCatalog({
    specVersion: "1.0",
    entries: [
      { identifier: "urn:air:x.com:a:b", version: "1.0.0", type: KnownType.A2aAgentCard, url: "u1" },
      { identifier: "urn:air:x.com:a:b", version: "2.0.0", type: KnownType.A2aAgentCard, url: "u2" },
    ],
  });
  assert.equal(versioned.valid, true, JSON.stringify(versioned.errors));
});

test("validateCatalog warns on non-urn:air identifier and unknown type", () => {
  const r = validateCatalog({
    specVersion: "1.0",
    entries: [{ identifier: "weather-tool", type: "text/plain", url: "u" }],
  });
  assert.equal(r.valid, true);
  assert.ok(r.warnings.some((w) => /urn:air/.test(w.message)));
  assert.ok(r.warnings.some((w) => /known type/.test(w.message)));
});

test("validateCatalog rejects trust identity domain mismatch", () => {
  const r = validateCatalog({
    specVersion: "1.0",
    entries: [
      {
        identifier: "urn:air:acme.com:agent:finance",
        type: KnownType.A2aAgentCard,
        url: "u",
        trustManifest: { identity: { identifier: "did:web:evil.com" } },
      },
    ],
  });
  assert.ok(r.errors.some((e) => /must align with the entry publisher/.test(e.message)));
});

test("CatalogBuilder builds and validates", () => {
  const built = new CatalogBuilder({ displayName: "Acme" })
    .addEntry({
      identifier: "urn:air:acme.com:mcp:weather",
      type: KnownType.McpServerCard,
      url: "https://acme.com/w.json",
    })
    .addNestedCatalog("urn:air:acme.com:catalog:ml", "https://acme.com/ml/ai-catalog.json")
    .validateOrThrow();
  assert.equal(built.entries.length, 2);
  assert.equal(built.host?.displayName, "Acme");
});

test("resolveDisplayName follows the spec resolution order", () => {
  assert.equal(
    resolveDisplayName({ identifier: "urn:air:x.com:mcp:weather", type: "t", displayName: "Override" }),
    "Override",
  );
  assert.equal(
    resolveDisplayName({ identifier: "urn:air:x.com:mcp:weather", type: "t" }, "Referenced"),
    "Referenced",
  );
  assert.equal(resolveDisplayName({ identifier: "urn:air:x.com:mcp:weather", type: "t" }), "weather");
});

test("selectLatest picks newest by semver then date", () => {
  const bySemver = selectLatest(
    [
      { identifier: "id", version: "1.0.0", type: "t", url: "u" },
      { identifier: "id", version: "2.1.0", type: "t", url: "u" },
      { identifier: "id", version: "2.0.0", type: "t", url: "u" },
    ],
    "id",
  );
  assert.equal(bySemver?.version, "2.1.0");

  const byDate = selectLatest(
    [
      { identifier: "id", updatedAt: "2026-01-01T00:00:00Z", type: "t", url: "u" },
      { identifier: "id", updatedAt: "2026-06-01T00:00:00Z", type: "t", url: "u" },
    ],
    "id",
  );
  assert.equal(byDate?.updatedAt, "2026-06-01T00:00:00Z");
});

test("parseLinkHeader and parseHtmlLink extract ai-catalog targets", () => {
  assert.equal(
    parseLinkHeader('</catalog/ai.json>; rel="ai-catalog"'),
    "/catalog/ai.json",
  );
  assert.equal(parseLinkHeader('</x>; rel="other"'), null);
  assert.equal(
    parseHtmlLink('<head><link rel="ai-catalog" href="/c/ai.json" type="application/ai-catalog+json"></head>'),
    "/c/ai.json",
  );
  assert.equal(parseHtmlLink("<link rel=stylesheet href=x.css>"), null);
});

test("resolveCatalog walks nested catalogs with a mock fetch", async () => {
  const root: AiCatalog = {
    specVersion: "1.0",
    entries: [
      { identifier: "urn:air:x.com:mcp:a", type: KnownType.McpServerCard, url: "https://x.com/a.json" },
      { identifier: "urn:air:x.com:catalog:sub", type: KnownType.AiCatalog, url: "https://x.com/sub.json" },
    ],
  };
  const sub: AiCatalog = {
    specVersion: "1.0",
    entries: [
      { identifier: "urn:air:x.com:mcp:b", type: KnownType.McpServerCard, url: "https://x.com/b.json" },
    ],
  };
  const fetchMock = async (url: string) =>
    new Response(JSON.stringify(url.endsWith("sub.json") ? sub : root), {
      status: 200,
      headers: { "content-type": "application/json" },
    });

  const entries = await resolveCatalog(root, { rootUrl: "https://x.com/ai-catalog.json", fetch: fetchMock });
  const ids = entries.map((e) => e.identifier).sort();
  assert.deepEqual(ids, ["urn:air:x.com:mcp:a", "urn:air:x.com:mcp:b"]);
  const b = entries.find((e) => e.identifier === "urn:air:x.com:mcp:b");
  assert.equal(b?.depth, 1);
});
