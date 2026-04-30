/**
 * Httping — Core orchestrator
 * Manages the ping loop, collects metrics, and dispatches output/alerts
 */

'use strict';

const https = require('https');
const http = require('http');
const { URL } = require('url');
const chalk = require('chalk');
const { Stats } = require('./stats.js');
const Output = require('./output.js');
const Alerts = require('./alerts.js');
const { loadEndpoints } = require('../utils/endpoints.js');

class Httping {
  /**
   * @param {Object} options
   * @param {string}   [options.url]           - Single URL to ping
   * @param {string}   [options.file]           - YAML/JSON file with endpoint list
   * @param {string}   [options.mode='terminal'] - terminal | json | csv
   * @param {string}   [options.output]         - Output file path
   * @param {number}   [options.count=0]        - 0 = unlimited
   * @param {number}   [options.interval=1000]  - ms between requests
   * @param {number}   [options.timeout=5000]  - ms before request times out
   * @param {Object}   [options.headers]        - Custom HTTP headers
   * @param {boolean}  [options.insecure=false]- Skip SSL verification
   * @param {boolean}  [options.color=true]    - Enable colors
   * @param {boolean}  [options.quiet=false]    - Suppress banner
   * @param {boolean}  [options.verbose=false] - Debug output
   */
  constructor(options) {
    this.options = {
      url: null,
      file: null,
      mode: 'terminal',
      output: null,
      count: 0,
      interval: 1000,
      timeout: 5000,
      headers: {},
      insecure: false,
      color: true,
      quiet: false,
      verbose: false,
      ...options,
    };

    this.stats = new Stats();
    this.output = new Output({
      mode: this.options.mode,
      outputPath: this.options.output,
      color: this.options.color,
      verbose: this.options.verbose,
    });
    this.alerts = new Alerts();

    /** @type {Map<string, EndpointMetrics>} */
    this.endpointMetrics = new Map();
    this.running = false;
    this.timers = [];
    this.startTime = null;
  }

  async run() {
    this.running = true;
    this.startTime = Date.now();

    // Build the endpoint list
    const endpoints = this._buildEndpointList();

    if (!this.options.quiet) {
      this._printBanner(endpoints);
    }

    // Initialize per-endpoint metrics
    for (const ep of endpoints) {
      this.endpointMetrics.set(ep.url, {
        url: ep.url,
        name: ep.name || ep.url,
        results: [],
        successCount: 0,
        failCount: 0,
        totalLatency: 0,
        minLatency: Infinity,
        maxLatency: -Infinity,
        sslExpiry: null,
        sslValid: null,
      });
    }

    // Perform first ping immediately
    await this._pingAll(endpoints);

    // Schedule recurring pings if count > 1 or 0 (unlimited)
    if (this.options.count === 0 || this.options.count > 1) {
      await this._schedulePings(endpoints);
    } else {
      // Single shot — print final stats and exit
      this._printFinalStats();
      await this.output.flush();
      process.exit(this._anyFailed() ? 1 : 0);
    }
  }

  /**
   * Build the list of endpoints to ping.
   * @returns {Array<{url: string, name?: string, method?: string}>}
   */
  _buildEndpointList() {
    const endpoints = [];

    if (this.options.url) {
      endpoints.push({ url: this.options.url, name: this.options.url });
    }

    if (this.options.file) {
      const fileEndpoints = loadEndpoints(this.options.file);
      for (const ep of fileEndpoints) {
        endpoints.push(ep);
      }
    }

    return endpoints;
  }

  /** Print startup banner */
  _printBanner(endpoints) {
    const color = this.options.color ? chalk : noColorChalk;
    const epList = endpoints.map(e => `  • ${e.name || e.url}`).join('\n');
    console.log(color.bold(`\n  ▲ httping v1.0.0 — HTTP Endpoint Health Checker\n`));
    console.log(`  Monitoring ${color.bold(endpoints.length)} endpoint(s):\n${epList}\n`);
    console.log(`  Mode: ${color.bold(this.options.mode)}  |  Interval: ${color.bold(this.options.interval + 'ms')}  |  Timeout: ${color.bold(this.options.timeout + 'ms')}\n`);
  }

  /**
   * Schedule recurring pings.
   * @param {Array} endpoints
   */
  async _schedulePings(endpoints) {
    let iterations = 0;

    const tick = async () => {
      if (!this.running) return;
      if (this.options.count > 0 && iterations >= this.options.count) {
        this._printFinalStats();
        await this.output.flush();
        process.exit(this._anyFailed() ? 1 : 0);
        return;
      }
      iterations++;
      await this._pingAll(endpoints);

      if (this.options.count === 0 || iterations < this.options.count) {
        const t = setTimeout(tick, this.options.interval);
        this.timers.push(t);
      } else {
        this._printFinalStats();
        await this.output.flush();
        process.exit(this._anyFailed() ? 1 : 0);
      }
    };

    return tick();
  }

  /**
   * Ping all endpoints concurrently.
   * @param {Array} endpoints
   */
  async _pingAll(endpoints) {
    const timestamp = new Date().toISOString();
    const results = await Promise.all(endpoints.map(ep => this._pingOne(ep)));

    for (const result of results) {
      this._recordResult(result);
      this.output.emit(result);
    }

    if (this.options.verbose) {
      const elapsed = ((Date.now() - this.startTime) / 1000).toFixed(1);
      console.log(`[${timestamp}] ping round complete (${elapsed}s elapsed)`);
    }
  }

  /**
   * Perform a single HTTP HEAD request to measure latency.
   * @param {{url: string, name?: string, method?: string}} endpoint
   * @returns {Promise<PingResult>}
   */
  _pingOne(endpoint) {
    return new Promise(resolve => {
      const start = Date.now();
      const timestamp = new Date().toISOString();
      const parsedUrl = new URL(endpoint.url);
      const isHttps = parsedUrl.protocol === 'https:';
      const lib = isHttps ? https : http;

      const reqOptions = {
        hostname: parsedUrl.hostname,
        port: parsedUrl.port || (isHttps ? 443 : 80),
        path: parsedUrl.pathname + parsedUrl.search,
        method: endpoint.method || 'HEAD',
        headers: {
          'User-Agent': 'httping/1.0.0',
          ...this.options.headers,
        },
        timeout: this.options.timeout,
        rejectUnauthorized: !this.options.insecure,
      };

      // SSL-specific: also check cert expiry
      let sslInfo = null;

      const req = lib.request(reqOptions, res => {
        const latency = Date.now() - start;
        const status = res.statusCode;

        // Capture SSL certificate info if HTTPS
        if (isHttps && res.socket) {
          sslInfo = this._extractSSLInfo(res.socket, endpoint.url);
        }

        resolve({
          url: endpoint.url,
          name: endpoint.name || endpoint.url,
          latency,
          status,
          statusOk: status >= 200 && status < 400,
          timestamp,
          ssl: sslInfo,
          error: null,
        });

        // Consume response body to free the connection
        res.resume();
      });

      req.on('error', err => {
        const latency = Date.now() - start;
        resolve({
          url: endpoint.url,
          name: endpoint.name || endpoint.url,
          latency,
          status: 0,
          statusOk: false,
          timestamp,
          ssl: null,
          error: err.message,
        });
      });

      req.on('timeout', () => {
        req.destroy();
        resolve({
          url: endpoint.url,
          name: endpoint.name || endpoint.url,
          latency: this.options.timeout,
          status: 0,
          statusOk: false,
          timestamp,
          ssl: null,
          error: 'timeout',
        });
      });

      req.end();
    });
  }

  /**
   * Extract SSL certificate info from a connected socket.
   * @param {import('tls').TLSSocket} socket
   * @param {string} url
   * @returns {Object|null}
   */
  _extractSSLInfo(socket, url) {
    try {
      const cert = socket.getPeerCertificate ? socket.getPeerCertificate() : null;
      if (!cert || Object.keys(cert).length === 0) return null;

      const validTo = cert.valid_to ? new Date(cert.valid_to) : null;
      const validFrom = cert.valid_from ? new Date(cert.valid_from) : null;
      const now = new Date();
      const daysUntilExpiry = validTo ? Math.ceil((validTo - now) / (1000 * 60 * 60 * 24)) : null;
      const issuer = cert.issuer ? (cert.issuer.O || cert.issuer.CN || 'unknown') : 'unknown';

      return {
        issuer,
        subject: cert.subject ? (cert.subject.CN || cert.subject.O || 'unknown') : 'unknown',
        validFrom: validFrom ? validFrom.toISOString() : null,
        validTo: validTo ? validTo.toISOString() : null,
        daysUntilExpiry,
        expired: cert.valid_to ? new Date(cert.valid_to) < now : false,
      };
    } catch {
      return null;
    }
  }

  /**
   * Record a ping result in the rolling stats buffer.
   * @param {PingResult} result
   */
  _recordResult(result) {
    const m = this.endpointMetrics.get(result.url);
    if (!m) return;

    m.results.push(result);
    if (m.results.length > 1000) m.results.shift(); // cap at 1000

    if (result.statusOk) {
      m.successCount++;
      m.totalLatency += result.latency;
      m.minLatency = Math.min(m.minLatency, result.latency);
      m.maxLatency = Math.max(m.maxLatency, result.latency);
    } else {
      m.failCount++;
    }

    if (result.ssl) {
      m.sslExpiry = result.ssl.daysUntilExpiry;
      m.sslValid = !result.ssl.expired;
    }
  }

  /** Print aggregated stats summary on exit */
  _printFinalStats() {
    if (this.options.quiet) return;
    const color = this.options.color ? chalk : noColorChalk;

    console.log(color.bold('\n─── httping summary ──────────────────────────────────────'));
    for (const [url, m] of this.endpointMetrics) {
      const total = m.successCount + m.failCount;
      const loss = total > 0 ? ((m.failCount / total) * 100).toFixed(1) : '0.0';
      const avg = m.successCount > 0 ? Math.round(m.totalLatency / m.successCount) : 0;
      const p50 = this._percentile(m.results.filter(r => r.statusOk).map(r => r.latency), 50);
      const p95 = this._percentile(m.results.filter(r => r.statusOk).map(r => r.latency), 95);
      const p99 = this._percentile(m.results.filter(r => r.statusOk).map(r => r.latency), 99);

      const statusColor = m.failCount === 0 ? 'green' : m.failCount < total * 0.1 ? 'yellow' : 'red';
      console.log(`\n  ${color.bold(m.name)}`);
      console.log(`  ${color[statusColor](`${m.successCount}/${total} ok  |  loss ${loss}%  |  avg ${avg}ms`)}`);
      if (m.successCount > 0) {
        console.log(`  latency: min=${m.minLatency}ms  p50=${p50}ms  p95=${p95}ms  p99=${p99}ms  max=${m.maxLatency}ms`);
      }
      if (m.sslExpiry !== null) {
        const sslColor = m.sslExpiry > 30 ? 'green' : m.sslExpiry > 7 ? 'yellow' : 'red';
        console.log(`  ssl: ${color[sslColor](`${m.sslExpiry} days until expiry`)}`);
      }
    }
    console.log(`\n  duration: ${((Date.now() - this.startTime) / 1000).toFixed(1)}s\n`);
  }

  /**
   * Calculate percentile from sorted array.
   * @param {number[]} arr
   * @param {number} p  0-100
   * @returns {number}
   */
  _percentile(arr, p) {
    if (arr.length === 0) return 0;
    const sorted = [...arr].sort((a, b) => a - b);
    const idx = Math.ceil((p / 100) * sorted.length) - 1;
    return sorted[Math.max(0, idx)];
  }

  /** Check if any endpoint had failures */
  _anyFailed() {
    for (const m of this.endpointMetrics.values()) {
      if (m.failCount > 0) return true;
    }
    return false;
  }
}

/** Minimal chalk replacement when colors are disabled */
const noColorChalk = new Proxy({}, {
  get: (_, name) => {
    if (name === 'bold') return s => s;
    return s => s;
  },
});

module.exports = Httping;
