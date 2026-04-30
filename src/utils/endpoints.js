/**
 * endpoints.js — Endpoint definition file loader
 * Supports YAML and JSON endpoint definition files
 */

'use strict';

const fs = require('fs');
const path = require('path');
const YAML = require('yaml');

/**
 * Load a list of endpoint definitions from a YAML or JSON file.
 *
 * Supported formats:
 *
 * YAML (list form):
 * ```yaml
 * endpoints:
 *   - url: https://api.example.com/health
 *     name: API Health
 *     method: GET
 *   - url: https://example.com
 * ```
 *
 * YAML (map form):
 * ```yaml
 * endpoints:
 *   api-health:
 *     url: https://api.example.com/health
 *     method: GET
 *   homepage:
 *     url: https://example.com
 * ```
 *
 * JSON:
 * ```json
 * {
 *   "endpoints": [
 *     { "url": "https://api.example.com/health", "name": "API Health" }
 *   ]
 * }
 * ```
 *
 * @param {string} filePath
 * @returns {Array<{url: string, name?: string, method?: string}>}
 */
function loadEndpoints(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Endpoints file not found: ${filePath}`);
  }

  const content = fs.readFileSync(filePath, 'utf8');
  const ext = path.extname(filePath).toLowerCase();

  let data;
  try {
    if (ext === '.yaml' || ext === '.yml') {
      data = YAML.parse(content);
    } else {
      data = JSON.parse(content);
    }
  } catch (err) {
    throw new Error(`Failed to parse endpoints file ${filePath}: ${err.message}`);
  }

  if (!data || typeof data !== 'object') {
    throw new Error(`Invalid endpoints file: expected an object, got ${typeof data}`);
  }

  // Normalise to array form
  const endpoints = data.endpoints || data;

  if (Array.isArray(endpoints)) {
    return _normalizeArray(endpoints);
  } else if (typeof endpoints === 'object') {
    // Map form: keys are endpoint names, values are endpoint objects
    return Object.entries(endpoints).map(([name, ep]) =>
      _normalizeOne({ ...ep, name })
    );
  }

  throw new Error(`Invalid endpoints format in ${filePath}`);
}

/**
 * Normalise an array of endpoint definitions (handles mixed formats).
 * @param {Array} raw
 * @returns {Array}
 */
function _normalizeArray(raw) {
  return raw.map(ep => {
    if (typeof ep === 'string') {
      // Plain string = URL only
      return { url: ep, name: ep };
    }
    return _normalizeOne(ep);
  });
}

/**
 * Normalise a single endpoint definition, ensuring url is set.
 * @param {Object|string} ep
 * @returns {{url: string, name?: string, method?: string}}
 */
function _normalizeOne(ep) {
  if (typeof ep === 'string') {
    return { url: ep, name: ep };
  }
  if (!ep.url) {
    throw new Error(`Endpoint definition missing required 'url' field: ${JSON.stringify(ep)}`);
  }
  return {
    url: ep.url,
    name: ep.name || ep.url,
    method: ep.method || 'HEAD',
  };
}

module.exports = { loadEndpoints };
