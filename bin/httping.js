#!/usr/bin/env node

/**
 * httping — CLI entry point
 * HTTP endpoint health checker with latency metrics, SSL monitoring, and alerting
 */

'use strict';

const { program } = require('commander');
const path = require('path');
const Httping = require('../src/lib/httping.js');
const { loadConfig } = require('../src/utils/config.js');

program
  .name('httping')
  .description('HTTP endpoint health checker with latency metrics, SSL monitoring, and alerting')
  .version('1.0.0')
  .option('-u, --url <url>', 'Target URL to ping')
  .option('-f, --file <path>', 'Path to endpoints config file (YAML/JSON)')
  .option('-c, --config <path>', 'Path to httping config file')
  .option('-m, --mode <mode>', 'Output mode: terminal | json | csv', 'terminal')
  .option('-o, --output <path>', 'Output file path (stdout if omitted)')
  .option('-n, --count <number>', 'Number of requests to make (0 = unlimited)', '0')
  .option('-i, --interval <ms>', 'Interval between requests in milliseconds', '1000')
  .option('-t, --timeout <ms>', 'Request timeout in milliseconds', '5000')
  .option('-H, --header <header>', 'Add custom header (key:value)', null, collectHeaders)
  .option('-C, --no-color', 'Disable color output')
  .option('-q, --quiet', 'Suppress startup banner')
  .option('-v, --verbose', 'Show verbose debug output')
  .option('--insecure', 'Skip SSL certificate verification')
  .option('--json', 'Shorthand for --mode json')
  .option('--csv', 'Shorthand for --mode csv');

program.parse(process.argv);

const opts = program.opts();

// Collect multiple --header flags
function collectHeaders(value, previous) {
  if (!previous) return [value];
  previous.push(value);
  return previous;
}

// Resolve config: CLI opts > config file > defaults
async function main() {
  let config = {};

  // Load config file if specified
  if (opts.config) {
    config = loadConfig(opts.config);
  } else {
    // Auto-discover in default locations
    const searchPaths = [
      './httping.yaml',
      './httping.yml',
      './httping.json',
      path.join(process.env.HOME || '', '.config/httping/httping.yaml'),
    ];
    for (const p of searchPaths) {
      try {
        config = loadConfig(p);
        break;
      } catch {
        // continue
      }
    }
  }

  // Merge: CLI opts override config file
  const options = {
    url: opts.url || config.url,
    file: opts.file || config.file,
    mode: opts.json ? 'json' : (opts.csv ? 'csv' : (opts.mode || config.mode || 'terminal')),
    output: opts.output || config.output,
    count: parseInt(opts.count || config.count || '0', 10),
    interval: parseInt(opts.interval || config.interval || '1000', 10),
    timeout: parseInt(opts.timeout || config.timeout || '5000', 10),
    headers: opts.header ? Object.fromEntries(
      opts.header.map(h => {
        const idx = h.indexOf(':');
        return idx > 0 ? [h.slice(0, idx).trim(), h.slice(idx + 1).trim()] : [h, ''];
      })
    ) : (config.headers || {}),
    insecure: opts.insecure || config.insecure || false,
    color: opts.color !== false && config.color !== false,
    quiet: opts.quiet || config.quiet || false,
    verbose: opts.verbose || config.verbose || false,
  };

  if (!options.url && !options.file) {
    console.error('Error: either --url or --file must be provided. Run --help for usage.');
    process.exit(1);
  }

  const app = new Httping(options);
  await app.run();
}

main().catch(err => {
  console.error(`Fatal: ${err.message}`);
  if (process.env.DEBUG) console.error(err.stack);
  process.exit(1);
});
