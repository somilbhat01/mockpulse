'use strict';

/**
 * Zero-dependency OpenAPI 3.x / Swagger 2.0 JSON -> MockPulse route importer.
 */

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options']);

/**
 * Converts OpenAPI path params `/users/{id}` to MockPulse `:id` syntax.
 * @param {string} openApiPath
 * @returns {string}
 */
function convertOpenApiPath(openApiPath) {
  const cleaned = String(openApiPath || '/').trim() || '/';
  return cleaned.replace(/\{([^}]+)\}/g, ':$1');
}

/**
 * Resolves a local JSON pointer like `#/components/schemas/User`.
 * @param {object} spec
 * @param {string} ref
 * @returns {object | null}
 */
function resolveRef(spec, ref) {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) return null;
  const parts = ref
    .slice(2)
    .split('/')
    .map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));

  let current = spec;
  for (const part of parts) {
    if (
      !current ||
      typeof current !== 'object' ||
      !Object.prototype.hasOwnProperty.call(current, part)
    ) {
      return null;
    }
    current = current[part];
  }
  return current && typeof current === 'object' ? current : null;
}

/**
 * Synthesizes a realistic mock value from an OpenAPI / JSON Schema node.
 * @param {object} spec
 * @param {object} schema
 * @param {Set<string>} [seenRefs]
 * @param {number} [depth]
 * @returns {unknown}
 */
function sampleFromSchema(spec, schema, seenRefs = new Set(), depth = 0) {
  if (!schema || typeof schema !== 'object' || depth > 5) {
    return null;
  }

  if (schema.$ref) {
    if (seenRefs.has(schema.$ref)) {
      return {};
    }
    const resolved = resolveRef(spec, schema.$ref);
    if (!resolved) return {};
    const nextSeen = new Set(seenRefs);
    nextSeen.add(schema.$ref);
    return sampleFromSchema(spec, resolved, nextSeen, depth + 1);
  }

  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined) return schema.default;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0];

  if (Array.isArray(schema.allOf) && schema.allOf.length > 0) {
    const merged = {};
    for (const part of schema.allOf) {
      const val = sampleFromSchema(spec, part, seenRefs, depth + 1);
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        Object.assign(merged, val);
      }
    }
    return merged;
  }

  if (Array.isArray(schema.oneOf) && schema.oneOf.length > 0) {
    return sampleFromSchema(spec, schema.oneOf[0], seenRefs, depth + 1);
  }
  if (Array.isArray(schema.anyOf) && schema.anyOf.length > 0) {
    return sampleFromSchema(spec, schema.anyOf[0], seenRefs, depth + 1);
  }

  const type = schema.type || (schema.properties ? 'object' : schema.items ? 'array' : 'string');

  switch (type) {
    case 'object': {
      const out = {};
      const props = schema.properties || {};
      for (const [key, propSchema] of Object.entries(props)) {
        out[key] = sampleFromSchema(spec, propSchema, seenRefs, depth + 1);
      }
      return out;
    }
    case 'array': {
      const item = sampleFromSchema(spec, schema.items || { type: 'string' }, seenRefs, depth + 1);
      return [item];
    }
    case 'integer':
      return 1;
    case 'number':
      return 99.5;
    case 'boolean':
      return true;
    case 'string': {
      switch (schema.format) {
        case 'uuid':
          return '{{$uuid}}';
        case 'date-time':
          return '{{$isoDate}}';
        case 'date':
          return '2026-01-15';
        case 'email':
          return 'user@example.com';
        case 'uri':
        case 'url':
          return 'https://example.com';
        default:
          return 'sample';
      }
    }
    default:
      return null;
  }
}

/**
 * Extracts the best success status code and body sample from an OpenAPI operation.
 * @param {object} spec
 * @param {object} operation
 * @returns {{ status: number, body: unknown }}
 */
function extractSuccessResponse(spec, operation) {
  const responses = operation?.responses || {};
  const codes = Object.keys(responses).sort();
  const successCode = codes.find((c) => /^2\d\d$/.test(c)) || codes[0] || '200';
  const status = /^\d{3}$/.test(successCode) ? Number.parseInt(successCode, 10) : 200;

  let respObj = responses[successCode];
  if (respObj?.$ref) {
    respObj = resolveRef(spec, respObj.$ref) || respObj;
  }

  // OpenAPI 3.x content
  const jsonContent =
    respObj?.content?.['application/json'] ||
    respObj?.content?.['application/problem+json'] ||
    (respObj?.content ? Object.values(respObj.content)[0] : null);

  if (jsonContent) {
    if (jsonContent.example !== undefined) {
      return { status, body: jsonContent.example };
    }
    if (jsonContent.examples && typeof jsonContent.examples === 'object') {
      const firstEx = Object.values(jsonContent.examples)[0];
      if (firstEx && firstEx.value !== undefined) {
        return { status, body: firstEx.value };
      }
    }
    if (jsonContent.schema) {
      return { status, body: sampleFromSchema(spec, jsonContent.schema) };
    }
  }

  // Swagger 2.0 schema
  if (respObj?.schema) {
    return { status, body: sampleFromSchema(spec, respObj.schema) };
  }

  return {
    status,
    body: {
      ok: true,
      summary: operation?.summary || operation?.operationId || 'Mock response',
      timestamp: '{{$isoDate}}'
    }
  };
}

/**
 * Imports an OpenAPI 3.x or Swagger 2.0 JSON object into MockPulse routes.
 * @param {object} spec
 * @returns {Array<object>}
 */
function importOpenApiSpec(spec) {
  if (!spec || typeof spec !== 'object' || !spec.paths || typeof spec.paths !== 'object') {
    throw new Error('Invalid OpenAPI/Swagger JSON: missing top-level "paths" object.');
  }

  const routes = [];
  for (const [rawPath, pathItem] of Object.entries(spec.paths)) {
    if (!pathItem || typeof pathItem !== 'object') continue;
    const mockPath = convertOpenApiPath(rawPath);

    for (const [methodKey, operation] of Object.entries(pathItem)) {
      const lower = methodKey.toLowerCase();
      if (!HTTP_METHODS.has(lower) || !operation || typeof operation !== 'object') {
        continue;
      }

      const upperMethod = lower.toUpperCase();
      const { status, body } = extractSuccessResponse(spec, operation);
      const slug = mockPath.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'root';

      routes.push({
        id: `openapi-${lower}-${slug}-${routes.length + 1}`,
        name: operation.summary || operation.operationId || `${upperMethod} ${mockPath}`,
        enabled: true,
        method: upperMethod,
        path: mockPath,
        status,
        delayMs: 0,
        errorRate: 0,
        headers: { 'Content-Type': 'application/json' },
        body
      });
    }
  }

  return routes;
}

module.exports = {
  convertOpenApiPath,
  sampleFromSchema,
  importOpenApiSpec
};
