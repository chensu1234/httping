# Architecture — httping

## Overview

httping is a Node.js CLI tool that performs HTTP health checks against one or more endpoints, measures latency, monitors SSL certificate expiry, and fires alerts through multiple channels.

## Core Components

### `bin/httping.js` — Entry Point
- Parses CLI arguments with `commander`
- Loads and merges configuration from file + CLI overrides
- Instantiates `Httping` and runs the monitoring loop

### `src/lib/httping.js` — Core Orchestrator
- **Endpoint list**: built from `--url` (single) or `--file` (batch)
- **Ping loop**: schedules concurrent `HEAD` requests at the configured `interval`
- **Metrics recording**: updates `Stats` tracker and `Output` emitter for each result
- **SSL inspection**: extracts cert info from `TLSSocket.getPeerCertificate()` after each HTTPS response
- **Final stats**: prints aggregated summary on exit (avg/p50/p95/p99 latency, loss%, SSL expiry)

### `src/lib/stats.js` — Statistics Tracker
- `EndpointStats`: rolling window (default 100 samples) of latencies
  - Computes avg, min, max, median, p95, p99
  - Tracks success/failure counts and loss%
- `Stats`: map of `EndpointStats` per URL for multi-endpoint monitoring

### `src/lib/output.js` — Output Renderer
- **terminal mode**: colorized per-status-code and per-latency output to stdout
- **json mode**: NDJSON (newline-delimited JSON) to stdout or file
- **csv mode**: RFC-4180 CSV to stdout or file

### `src/lib/alerts.js` — Alert Dispatcher
- Tracks consecutive failures; fires `console + file` alert after threshold
- Alerts on slow responses (latency > threshold)
- Alerts on SSL expiry / near-expiry
- Channels: console (stderr), local log file, shell command (`HTTPPING_ALERT_COMMAND`), webhook (`HTTPPING_WEBHOOK_URL`)

### `src/utils/config.js` — Config Loader
- Loads YAML or JSON config files
- Auto-discovers `httping.yaml` / `httping.yml` / `httping.json` in `.` and `~/.config/httping/`

### `src/utils/endpoints.js` — Endpoint Definition Loader
- Supports YAML list form, YAML map form, and JSON
- Normalises both forms to a consistent `{ url, name, method }` schema

## Request Flow

```
Httping.run()
  └─ _buildEndpointList()          → array of endpoint objects
  └─ _pingAll(endpoints)
       └─ Promise.all(_pingOne(ep) for each endpoint)
            └─ lib.request()         → HTTP/HTTPS HEAD request
                 └─ on response:
                      └─ _extractSSLInfo()   (HTTPS only)
                      └─ _recordResult()
                      └─ Output.emit()
                      └─ Alerts.evaluate()
```

## Configuration Precedence

```
defaults < config file < CLI arguments
```

CLI arguments always win over config file values. A config value of `null` in CLI parsing is treated as "not set" and thus does not override the config file.

## Alert Deduplication

Alerts are deduplicated per `(type, url, date)` to prevent alert storms during continuous monitoring. Each unique key fires at most once per calendar day.

## SSL Certificate Monitoring

On every HTTPS response, `socket.getPeerCertificate()` is called to extract:
- `issuer`, `subject`
- `valid_from`, `valid_to` (parsed to `daysUntilExpiry`)
- `expired` flag

These values are surfaced in terminal output and aggregated in the final stats summary.
