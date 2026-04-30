/**
 * config.js — YAML/JSON config file loader
 * Auto-discovers and merges httping configuration files
 */

'use strict';

const fs = require('fs');
const path = require('path');
const YAML = require('yaml');

/**
 * Load a config file (YAML or JSON) from the given path.
 * Throws if the file cannot be read or parsed.
 *
 * @param {string} filePath  - Absolute or relative path
 * @returns {Object}         - Parsed config object
 */
function loadConfig(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Config file not found: ${filePath}`);
  }

  const content = fs.readFileSync(filePath, 'utf8');
  const ext = path.extname(filePath).toLowerCase();

  try {
    if (ext === '.yaml' || ext === '.yml') {
      return YAML.parse(content) || {};
    } else if (ext === '.json') {
      return JSON.parse(content);
    } else {
      // Try YAML first, fall back to JSON
      try {
        return YAML.parse(content) || {};
      } catch {
        return JSON.parse(content);
      }
    }
  } catch (err) {
    throw new Error(`Failed to parse config file ${filePath}: ${err.message}`);
  }
}

/**
 * Merge default config with a user config (CLI overrides take precedence).
 * @param {Object} defaults
 * @param {Object} overrides
 * @returns {Object}
 */
function mergeConfig(defaults, overrides) {
  return {
    ...defaults,
    ...Object.fromEntries(
      Object.entries(overrides).filter(([, v]) => v !== undefined && v !== null)
    ),
  };
}

module.exports = { loadConfig, mergeConfig };
