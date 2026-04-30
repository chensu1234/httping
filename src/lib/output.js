/**
 * Output — Handles all output rendering and file writing
 * Supports terminal (colorized), JSON, and CSV modes
 */

'use strict';

const fs = require('fs');
const path = require('path');
const chalk = require('chalk');

/**
 * Format a latency value with a unit.
 * @param {number} ms
 * @returns {string}
 */
function fmtLatency(ms) {
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${ms}ms`;
}

/**
 * Map HTTP status code to a chalk color.
 * @param {number} status
 * @param {boolean} color
 * @returns {Function}
 */
function statusColor(status, color) {
  if (!color) return s => s;
  if (status === 0) return chalk.red;
  if (status < 300) return chalk.green;
  if (status < 400) return chalk.cyan;
  if (status < 500) return chalk.yellow;
  return chalk.red;
}

/**
 * Map latency to a chalk color (faster = green, slower = red).
 * @param {number} ms
 * @param {boolean} color
 * @returns {Function}
 */
function latencyColor(ms, color) {
  if (!color) return s => s;
  if (ms < 100) return chalk.green;
  if (ms < 300) return chalk.yellow;
  if (ms < 1000) return chalk.hex('#f97316'); // orange
  return chalk.red;
}

/**
 * Map SSL days-until-expiry to a chalk color.
 * @param {number|null} days
 * @param {boolean} color
 * @returns {Function}
 */
function sslColor(days, color) {
  if (!color) return s => s;
  if (days === null) return chalk.dim;
  if (days > 30) return chalk.green;
  if (days > 7) return chalk.yellow;
  return chalk.red;
}

class Output {
  /**
   * @param {Object} options
   * @param {string} [options.mode='terminal']
   * @param {string} [options.outputPath]
   * @param {boolean} [options.color=true]
   * @param {boolean} [options.verbose=false]
   */
  constructor(options) {
    this.mode = options.mode || 'terminal';
    this.outputPath = options.outputPath || null;
    this.color = options.color !== false;
    this.verbose = options.verbose || false;
    this.outputStream = null;
    this.csvHeader = false;
    this._openStream();
  }

  _openStream() {
    if (!this.outputPath) return;
    try {
      // Always overwrite the output file on start
      this.outputStream = fs.createWriteStream(this.outputPath, { flags: 'w', encoding: 'utf8' });
    } catch (err) {
      console.error(`Warning: could not open output file ${this.outputPath}: ${err.message}`);
    }
  }

  /**
   * Emit a single ping result through the current output mode.
   * @param {PingResult} result
   */
  emit(result) {
    switch (this.mode) {
      case 'json':
        this._emitJSON(result);
        break;
      case 'csv':
        this._emitCSV(result);
        break;
      case 'terminal':
      default:
        this._emitTerminal(result);
    }
  }

  /**
   * Render a result to the terminal with colors.
   * @param {PingResult} result
   */
  _emitTerminal(result) {
    const color = this.color ? chalk : noColor;
    const sc = statusColor(result.status, this.color);
    const lc = latencyColor(result.latency, this.color);
    const ssl = result.ssl;
    const sslDays = ssl ? ssl.daysUntilExpiry : null;

    const parts = [
      color.dim(result.timestamp.replace('T', ' ').slice(0, 19)),
      sc(`[${result.status || 'ERR'}]`),
      lc(fmtLatency(result.latency)),
      color.cyan(result.name),
    ];

    if (sslDays !== null) {
      parts.push(color.dim('ssl:'), sslColor(sslDays, this.color)(`${sslDays}d`));
    }

    if (result.error) {
      parts.push(color.red(`(!${result.error}`));
    }

    const line = parts.join('  ');
    console.log(line);
  }

  /**
   * Emit a result as a JSON line (NDJSON).
   * @param {PingResult} result
   */
  _emitJSON(result) {
    const line = JSON.stringify({
      timestamp: result.timestamp,
      url: result.url,
      name: result.name,
      latency_ms: result.latency,
      status: result.status,
      status_ok: result.statusOk,
      error: result.error,
      ssl: result.ssl,
    });
    this._write(line);
  }

  /**
   * Emit a result as a CSV row.
   * @param {PingResult} result
   */
  _emitCSV(result) {
    if (!this.csvHeader) {
      const header = 'timestamp,url,name,latency_ms,status,status_ok,error,ssl_days_until_expiry,ssl_issuer\n';
      this._write(header);
      this.csvHeader = true;
    }
    const sslDays = result.ssl ? result.ssl.daysUntilExpiry : '';
    const sslIssuer = result.ssl ? `"${(result.ssl.issuer || '').replace(/"/g, '""')}"` : '';
    const line = [
      result.timestamp,
      `"${result.url}"`,
      `"${result.name}"`,
      result.latency,
      result.status,
      result.statusOk,
      `"${(result.error || '').replace(/"/g, '""')}"`,
      sslDays,
      sslIssuer,
    ].join(',') + '\n';
    this._write(line);
  }

  /**
   * Write a string to the output file or stdout.
   * @param {string} s
   */
  _write(s) {
    if (this.outputStream) {
      this.outputStream.write(s + '\n');
    } else {
      process.stdout.write(s + '\n');
    }
  }

  /**
   * Flush and close the output stream.
   */
  async flush() {
    if (this.outputStream) {
      await new Promise(resolve => this.outputStream.end(resolve));
    }
  }
}

/** Minimal chalk replacement for no-color mode */
const noColor = new Proxy({}, {
  get: (_, name) => {
    if (name === 'dim') return s => s;
    if (name === 'bold') return s => s;
    return s => s;
  },
});

module.exports = Output;
