/**
 * Alerts — Alert dispatch module
 * Handles console alerts, file logging, shell commands, and HTTP webhooks
 * on ping failures, slow responses, or SSL certificate issues
 */

'use strict';

const fs = require('fs');
const { exec } = require('child_process');
const https = require('https');
const http = require('http');
const path = require('path');
const { URL } = require('url');

/**
 * Default alert thresholds
 */
const DEFAULTS = {
  failureThreshold: 3,      // consecutive failures before alerting
  latencyThreshold: 2000,  // ms — alert if latency exceeds this
  sslExpiryThreshold: 14, // days — alert if cert expires within this
};

/**
 * Alert action types
 * @typedef {'console'|'file'|'command'|'webhook'} AlertAction
 */

class Alerts {
  constructor(options = {}) {
    this.options = { ...DEFAULTS, ...options };
    /** @type {Map<string, ConsecutiveFailures>} */
    this._failureCounters = new Map();
    /** @type {Set<string>} */
    this._alertedToday = new Set();
    this._alertLogPath = path.join(process.env.HOME || '/tmp', '.httping_alerts.log');
  }

  /**
   * Evaluate a ping result and fire alerts if thresholds are exceeded.
   * @param {PingResult} result
   */
  evaluate(result) {
    this._checkFailure(result);
    this._checkSlowLatency(result);
    this._checkSSLExpiry(result);
  }

  /**
   * Track consecutive failures and alert on threshold breach.
   * @param {PingResult} result
   */
  _checkFailure(result) {
    const key = `fail:${result.url}`;
    if (!result.statusOk) {
      const count = (this._failureCounters.get(key) || 0) + 1;
      this._failureCounters.set(key, count);

      if (count >= this.options.failureThreshold) {
        this._fire({
          type: 'failure',
          endpoint: result.name || result.url,
          message: `Endpoint DOWN (HTTP ${result.status || result.error}) after ${count} consecutive failures`,
          url: result.url,
          latency: result.latency,
          status: result.status,
          error: result.error,
        });
        // Reset after alerting
        this._failureCounters.set(key, 0);
      }
    } else {
      // Reset counter on success
      this._failureCounters.set(key, 0);
    }
  }

  /**
   * Alert if response latency exceeds threshold.
   * @param {PingResult} result
   */
  _checkSlowLatency(result) {
    if (!result.statusOk) return;
    if (result.latency > this.options.latencyThreshold) {
      this._fire({
        type: 'slow',
        endpoint: result.name || result.url,
        message: `Slow response: ${result.latency}ms (threshold: ${this.options.latencyThreshold}ms)`,
        url: result.url,
        latency: result.latency,
      });
    }
  }

  /**
   * Alert if SSL certificate is expiring or expired.
   * @param {PingResult} result
   */
  _checkSSLExpiry(result) {
    if (!result.ssl) return;
    const days = result.ssl.daysUntilExpiry;
    if (days === null) return;

    if (days <= 0) {
      this._fire({
        type: 'ssl_expired',
        endpoint: result.name || result.url,
        message: `SSL certificate EXPIRED on ${result.url}`,
        url: result.url,
        ssl: result.ssl,
      });
    } else if (days <= this.options.sslExpiryThreshold) {
      this._fire({
        type: 'ssl_expiring',
        endpoint: result.name || result.url,
        message: `SSL certificate expires in ${days} day(s) on ${result.url} (threshold: ${this.options.sslExpiryThreshold}d)`,
        url: result.url,
        ssl: result.ssl,
      });
    }
  }

  /**
   * Fire an alert through all configured channels.
   * @param {Object} alert
   * @param {string} alert.type       - failure | slow | ssl_expired | ssl_expiring
   * @param {string} alert.endpoint   - display name
   * @param {string} alert.message    - human-readable message
   */
  _fire(alert) {
    const alertKey = `${alert.type}:${alert.url}`;
    const now = new Date().toISOString().slice(0, 10);

    // Deduplicate alerts per type per day (avoid alert storms)
    const dedupKey = `${alertKey}:${now}`;
    if (this._alertedToday.has(dedupKey)) return;
    this._alertedToday.add(dedupKey);

    const payload = {
      ...alert,
      timestamp: new Date().toISOString(),
      source: 'httping',
    };

    // Always print to console
    this._alertConsole(payload);

    // Log to file
    this._alertFile(payload);

    // Shell command (if configured via HTTPPING_ALERT_COMMAND env)
    if (process.env.HTTPPING_ALERT_COMMAND) {
      this._alertCommand(payload, process.env.HTTPPING_ALERT_COMMAND);
    }

    // Webhook (if configured via HTTPPING_WEBHOOK_URL env)
    if (process.env.HTTPPING_WEBHOOK_URL) {
      this._alertWebhook(payload, process.env.HTTPPING_WEBHOOK_URL);
    }
  }

  /**
   * Print alert to stderr with a distinctive prefix.
   * @param {Object} alert
   */
  _alertConsole(alert) {
    const tags = {
      failure: '[DOWN]',
      slow: '[SLOW]',
      ssl_expired: '[SSL!]',
      ssl_expiring: '[SSL]',
    };
    const tag = tags[alert.type] || '[ALERT]';
    console.error(`\n  ${tag} ${alert.message}\n`);
  }

  /**
   * Append alert to the local alert log file.
   * @param {Object} alert
   */
  _alertFile(alert) {
    try {
      const line = JSON.stringify(alert) + '\n';
      fs.appendFileSync(this._alertLogPath, line, 'utf8');
    } catch {
      // Silently ignore file write failures
    }
  }

  /**
   * Execute a shell command with alert data as environment variables.
   * @param {Object} alert
   * @param {string} command
   */
  _alertCommand(alert, command) {
    const env = {
      ...process.env,
      HTTPPING_ALERT_TYPE: alert.type,
      HTTPPING_ALERT_ENDPOINT: alert.endpoint,
      HTTPPING_ALERT_MESSAGE: alert.message,
      HTTPPING_ALERT_URL: alert.url || '',
      HTTPPING_ALERT_TIMESTAMP: alert.timestamp,
    };
    exec(command, { env }, (err, stdout, stderr) => {
      if (err && process.env.DEBUG) {
        console.error('Alert command error:', err.message);
      }
    });
  }

  /**
   * POST alert payload to a webhook URL.
   * @param {Object} alert
   * @param {string} webhookUrl
   */
  _alertWebhook(alert, webhookUrl) {
    const body = JSON.stringify(alert);
    let lib = http;
    const parsed = new URL(webhookUrl);
    if (parsed.protocol === 'https:') lib = https;

    const reqOptions = {
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
        'User-Agent': 'httping/1.0.0',
      },
    };

    const req = lib.request(reqOptions, res => {
      res.resume();
    });
    req.on('error', () => { /* silently ignore webhook failures */ });
    req.write(body);
    req.end();
  }
}

module.exports = Alerts;
