/**
 * httping unit tests
 * Run with: node --test test/*.test.js
 */

'use strict';

const { test, describe, mock, beforeEach } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');

// ─── Mock Httping without making real HTTP requests ──────────────────────────

// ─── Stats module tests ───────────────────────────────────────────────────────
describe('EndpointStats', () => {
  const { EndpointStats } = require('../src/lib/stats.js');

  test('records successes and computes avg/min/max correctly', () => {
    const s = new EndpointStats('test');
    s.recordSuccess(50);
    s.recordSuccess(100);
    s.recordSuccess(150);

    assert.strictEqual(s.successes, 3);
    assert.strictEqual(s.failures, 0);
    assert.strictEqual(s.avgLatency, 100);
    assert.strictEqual(s.minLatency, 50);
    assert.strictEqual(s.maxLatency, 150);
    assert.strictEqual(s.lossPercent, 0);
    assert.strictEqual(s.uptimePercent, 100);
  });

  test('records failures correctly', () => {
    const s = new EndpointStats('test');
    s.recordSuccess(50);
    s.recordFailure('connection refused');
    s.recordFailure('timeout');

    assert.strictEqual(s.successes, 1);
    assert.strictEqual(s.failures, 2);
    assert.strictEqual(s.lossPercent, parseFloat(((2 / 3) * 100).toFixed(2)));
    assert.strictEqual(s.uptimePercent, parseFloat(((1 / 3) * 100).toFixed(2)));
  });

  test('computes p95 and p99 latencies', () => {
    const s = new EndpointStats('test');
    // 100 latencies from 1 to 100 ms
    for (let i = 1; i <= 100; i++) s.recordSuccess(i);

    assert.strictEqual(s.p95Latency, 95);
    assert.strictEqual(s.p99Latency, 99);
  });

  test('snapshot() returns a plain object', () => {
    const s = new EndpointStats('test-endpoint');
    s.recordSuccess(42);

    const snap = s.snapshot();
    assert.strictEqual(snap.name, 'test-endpoint');
    assert.strictEqual(snap.successes, 1);
    assert.strictEqual(typeof snap.avgLatency, 'number');
  });
});

describe('Stats multi-endpoint manager', () => {
  const { Stats } = require('../src/lib/stats.js');

  test('getOrCreate creates a new tracker if not present', () => {
    const stats = new Stats();
    const t1 = stats.getOrCreate('https://a.com');
    const t2 = stats.getOrCreate('https://b.com');

    assert.notStrictEqual(t1, t2);
    assert.strictEqual(t1.name, 'https://a.com');
    assert.strictEqual(t2.name, 'https://b.com');
  });

  test('getOrCreate returns the same tracker on repeated calls', () => {
    const stats = new Stats();
    const t1 = stats.getOrCreate('https://a.com');
    const t2 = stats.getOrCreate('https://a.com');
    assert.strictEqual(t1, t2);
  });

  test('snapshots() returns all endpoint stats', () => {
    const stats = new Stats();
    stats.getOrCreate('https://a.com').recordSuccess(10);
    stats.getOrCreate('https://b.com').recordFailure('err');

    const snaps = stats.snapshots();
    assert.strictEqual(snaps.length, 2);
  });
});

// ─── Output module tests ──────────────────────────────────────────────────────
describe('Output', () => {
  const Output = require('../src/lib/output.js');

  test('instantiates without error in all modes', () => {
    const modes = ['terminal', 'json', 'csv'];
    for (const mode of modes) {
      const o = new Output({ mode, color: false });
      assert.strictEqual(o.mode, mode);
    }
  });

  test('emit does not throw for any result shape', () => {
    const o = new Output({ mode: 'terminal', color: false });

    // Valid result
    assert.doesNotThrow(() => o.emit({
      timestamp: '2026-04-30T10:00:00.000Z',
      url: 'https://example.com',
      name: 'example',
      latency: 120,
      status: 200,
      statusOk: true,
      error: null,
      ssl: null,
    }));

    // Error result
    assert.doesNotThrow(() => o.emit({
      timestamp: '2026-04-30T10:00:00.000Z',
      url: 'https://example.com',
      name: 'example',
      latency: 5000,
      status: 0,
      statusOk: false,
      error: 'timeout',
      ssl: null,
    }));

    // With SSL info
    assert.doesNotThrow(() => o.emit({
      timestamp: '2026-04-30T10:00:00.000Z',
      url: 'https://expired.badssl.com/',
      name: 'expired cert',
      latency: 80,
      status: 200,
      statusOk: true,
      error: null,
      ssl: {
        issuer: 'DigiCert',
        subject: '*.badssl.com',
        validTo: '2025-01-01T00:00:00.000Z',
        validFrom: '2020-01-01T00:00:00.000Z',
        daysUntilExpiry: -100,
        expired: true,
      },
    }));
  });
});

// ─── Endpoints loader tests ───────────────────────────────────────────────────
describe('endpoints loader', () => {
  const { loadEndpoints } = require('../src/utils/endpoints.js');
  const fixturesDir = path.join(__dirname, 'fixtures');

  test('loads list-form YAML correctly', () => {
    const eps = loadEndpoints(path.join(fixturesDir, 'endpoints-list.yaml'));
    assert.strictEqual(eps.length, 2);
    assert.strictEqual(eps[0].url, 'https://a.com/health');
    assert.strictEqual(eps[0].name, 'Service A');
    assert.strictEqual(eps[1].url, 'https://b.com');
    assert.strictEqual(eps[1].name, 'https://b.com'); // name defaults to url
  });

  test('loads map-form YAML correctly', () => {
    const eps = loadEndpoints(path.join(fixturesDir, 'endpoints-map.yaml'));
    assert.strictEqual(eps.length, 2);
    const names = eps.map(e => e.name);
    assert.ok(names.includes('svc-a'), 'should contain svc-a');
    assert.ok(names.includes('svc-b'), 'should contain svc-b');
  });

  test('throws for missing url field', () => {
    const badFile = path.join(fixturesDir, 'endpoints-bad.yaml');
    assert.throws(
      () => loadEndpoints(badFile),
      /url.*field/
    );
  });

  test('throws for non-existent file', () => {
    assert.throws(() => loadEndpoints('/nonexistent/path.yaml'));
  });
});

// ─── Config loader tests ──────────────────────────────────────────────────────
describe('config loader', () => {
  const { loadConfig, mergeConfig } = require('../src/utils/config.js');

  test('loads valid YAML config', () => {
    const cfg = loadConfig(path.join(__dirname, 'fixtures', 'config.yaml'));
    assert.strictEqual(cfg.mode, 'terminal');
    assert.strictEqual(cfg.interval, 500);
    assert.strictEqual(cfg.timeout, 3000);
  });

  test('mergeConfig prefers non-null overrides', () => {
    const defaults = { a: 1, b: 2, c: 3 };
    const overrides = { b: null, c: 99, d: 4 };
    const merged = mergeConfig(defaults, overrides);

    assert.strictEqual(merged.a, 1);
    assert.strictEqual(merged.b, 2);     // null override is filtered
    assert.strictEqual(merged.c, 99);
    assert.strictEqual(merged.d, 4);
  });
});
