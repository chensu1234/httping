/**
 * Stats — Rolling statistics tracker
 * Maintains a windowed view of latency and error rates per endpoint
 */

'use strict';

/**
 * Statistics tracker for a single endpoint
 */
class EndpointStats {
  constructor(name, windowSize = 100) {
    this.name = name;
    this.windowSize = windowSize;
    this.latencies = [];       // rolling window of latencies (ms)
    this.errors = [];           // rolling window of error strings
    this.successes = 0;
    this.failures = 0;
    this.startTime = Date.now();
  }

  /**
   * Record a successful ping.
   * @param {number} latency  milliseconds
   */
  recordSuccess(latency) {
    this.latencies.push(latency);
    if (this.latencies.length > this.windowSize) this.latencies.shift();
    this.successes++;
  }

  /**
   * Record a failed ping.
   * @param {string} reason  error message
   */
  recordFailure(reason) {
    this.errors.push({ time: Date.now(), reason });
    if (this.errors.length > this.windowSize) this.errors.shift();
    this.failures++;
  }

  /** Get average latency over the window */
  get avgLatency() {
    if (this.latencies.length === 0) return 0;
    return Math.round(this.latencies.reduce((a, b) => a + b, 0) / this.latencies.length);
  }

  /** Get minimum latency in the window */
  get minLatency() {
    if (this.latencies.length === 0) return 0;
    return Math.min(...this.latencies);
  }

  /** Get maximum latency in the window */
  get maxLatency() {
    if (this.latencies.length === 0) return 0;
    return Math.max(...this.latencies);
  }

  /** Get median latency */
  get medianLatency() {
    if (this.latencies.length === 0) return 0;
    const sorted = [...this.latencies].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
  }

  /** Get p95 latency */
  get p95Latency() {
    if (this.latencies.length === 0) return 0;
    const sorted = [...this.latencies].sort((a, b) => a - b);
    const idx = Math.max(0, Math.floor((95 / 100) * sorted.length) - 1);
    return sorted[idx];
  }

  /** Get p99 latency */
  get p99Latency() {
    if (this.latencies.length === 0) return 0;
    const sorted = [...this.latencies].sort((a, b) => a - b);
    const idx = Math.max(0, Math.floor((99 / 100) * sorted.length) - 1);
    return sorted[idx];
  }

  /** Packet loss percentage */
  get lossPercent() {
    const total = this.successes + this.failures;
    if (total === 0) return 0;
    return parseFloat(((this.failures / total) * 100).toFixed(2));
  }

  /** Uptime percentage */
  get uptimePercent() {
    const total = this.successes + this.failures;
    if (total === 0) return 100;
    return parseFloat(((this.successes / total) * 100).toFixed(2));
  }

  /** Total requests sent */
  get totalRequests() {
    return this.successes + this.failures;
  }

  /** Current requests per second (rolling) */
  get currentRPS() {
    const windowMs = this.windowSize * 1000; // approximate
    const elapsed = (Date.now() - this.startTime) / 1000;
    return elapsed > 0 ? parseFloat((this.totalRequests / elapsed).toFixed(2)) : 0;
  }

  /**
   * Return a plain object snapshot of current stats.
   * @returns {Object}
   */
  snapshot() {
    return {
      name: this.name,
      successes: this.successes,
      failures: this.failures,
      totalRequests: this.totalRequests,
      avgLatency: this.avgLatency,
      minLatency: this.minLatency,
      maxLatency: this.maxLatency,
      medianLatency: this.medianLatency,
      p95Latency: this.p95Latency,
      p99Latency: this.p99Latency,
      lossPercent: this.lossPercent,
      uptimePercent: this.uptimePercent,
      rps: this.currentRPS,
      windowSize: this.latencies.length,
    };
  }

  reset() {
    this.latencies = [];
    this.errors = [];
    this.successes = 0;
    this.failures = 0;
    this.startTime = Date.now();
  }
}

/**
 * Multi-endpoint stats manager
 */
class Stats {
  constructor() {
    /** @type {Map<string, EndpointStats>} */
    this.byEndpoint = new Map();
  }

  /**
   * Get or create stats tracker for an endpoint.
   * @param {string} name
   * @returns {EndpointStats}
   */
  getOrCreate(name) {
    if (!this.byEndpoint.has(name)) {
      this.byEndpoint.set(name, new EndpointStats(name));
    }
    return this.byEndpoint.get(name);
  }

  /**
   * Record a ping result.
   * @param {{url: string, latency: number, statusOk: boolean, error: string|null}} result
   */
  record(result) {
    const stats = this.getOrCreate(result.url);
    if (result.statusOk) {
      stats.recordSuccess(result.latency);
    } else {
      stats.recordFailure(result.error || 'unknown');
    }
  }

  /**
   * Get all snapshots.
   * @returns {Object[]}
   */
  snapshots() {
    return [...this.byEndpoint.values()].map(s => s.snapshot());
  }
}

module.exports = { Stats, EndpointStats };
