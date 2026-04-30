# httping — HTTP Endpoint Health Checker

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)
[![Node Version](https://img.shields.io/badge/Node.js-18+-339933.svg)](https://nodejs.org/)
[![npm Version](https://img.shields.io/badge/npm-9+-CB3837.svg)](https://npmjs.com/)
[![Build Status](https://img.shields.io/badge/build-passing-brightgreen.svg)](#)
[![Platform](https://img.shields.io/badge/platform-Linux%20%7C%20macOS%20%7C%20Windows-brightgreen.svg)](#)

> A fast, configurable HTTP endpoint health checker with latency metrics, SSL certificate monitoring, and flexible alerting — built for DevOps, SREs, and developers who live in the terminal.

---

## ✨ Features

- **⚡ Fast HTTP probing** — Sends `HEAD` requests (minimal overhead) with configurable interval and timeout
- **📊 Latency percentiles** — Tracks avg, min, max, p50, p95, p99 latency across a rolling window
- **🔒 SSL monitoring** — Inspects TLS certificates on every HTTPS response; reports days-until-expiry and expiry alerts
- **📁 Batch monitoring** — Define multiple endpoints in a YAML/JSON file and monitor them all at once
- **🎨 Colorized terminal output** — Status codes and latency values color-coded by severity
- **📄 Structured export** — NDJSON and CSV output modes for piping into downstream systems or SIEM tools
- **🔔 Multi-channel alerting** — Console, local log file, shell command, and HTTP webhook on failure / slow response / SSL expiry
- **⚙️ YAML/JSON configuration** — Full config file support with auto-discovery; CLI flags always take precedence
- **📦 Zero external runtime dependencies** — Pure Node.js with only three dev-free production deps (commander, chalk, yaml)
- **🧪 Comprehensive unit tests** — Node.js built-in test runner; no CI service required

---

## 🏃 Quick Start

### Prerequisites

- Node.js **18.0.0** or later

### Installation

```bash
# Clone the repository
git clone https://github.com/yourusername/httping.git
cd httping

# Install dependencies
npm install

# Run immediately (shows help)
node ./bin/httping.js --help

# Install globally
sudo npm link
# Now 'httping' is available system-wide
```

### Basic Usage

```bash
# Ping a single endpoint (3 rounds, 2s apart)
httping --url https://httpbin.org/status/200 --count 3 --interval 2000

# Check an HTTPS endpoint and watch its SSL cert
httping --url https://badssl.com/ --count 5 --interval 1000

# Batch-monitor a list of endpoints from a file
httping --file ./config/endpoints.yaml --count 0   # 0 = run forever

# Output as NDJSON for ingestion by a log pipeline
httping --url https://api.example.com/health --mode json --output /tmp/httping.ndjson

# Suppress banner, run quietly
httping --url https://api.example.com/health --quiet --count 3

# Debug mode — shows internal timing
httping --url https://api.example.com/health --verbose
```

---

## ⚙️ Configuration

httping can be configured via a YAML or JSON file. By default it searches for one in:

```
./httping.yaml          # Current working directory
./httping.yml
./httping.json
~/.config/httping/httping.yaml   # Per-user config
```

Or specify a custom path explicitly:

```bash
httping --file ./config/endpoints.yaml --config /etc/httping.yaml
```

### Config File Format (YAML)

```yaml
# ─── Target ───────────────────────────────────────────────────────────────────
# url: https://api.example.com/health        # single endpoint
# file: ./config/endpoints.yaml              # or a batch endpoints file

# ─── Output ──────────────────────────────────────────────────────────────────
mode: terminal                  # terminal | json | csv
output: /var/log/httping.json   # Output file (stdout if omitted)

# ─── Behaviour ────────────────────────────────────────────────────────────────
count: 0                        # 0 = unlimited; exit after N ping rounds
interval: 1000                 # Milliseconds between ping rounds
timeout: 5000                  # Request timeout in milliseconds
insecure: false                # Skip SSL certificate verification

# ─── Display ───────────────────────────────────────────────────────────────────
colors: true                    # Force color output (auto-detected if omitted)
quiet: false                    # Suppress banner and summary
verbose: false                  # Show debug output

# ─── Custom HTTP headers ───────────────────────────────────────────────────────
# headers:
#   Authorization: "Bearer token"
#   X-Custom-Header: "my-value"

# ─── Alert thresholds (env vars also supported) ────────────────────────────────
# alertThresholds:
#   failureCount: 3            # consecutive failures before alerting
#   latencyMs: 2000           # alert if latency exceeds this
#   sslExpiryDays: 14         # alert if cert expires within this window
```

### Environment Variables

| Variable | Description |
|---|---|
| `HTTPPING_ALERT_COMMAND` | Shell command executed on each alert |
| `HTTPPING_WEBHOOK_URL` | HTTP(S) URL to POST alert JSON to |
| `DEBUG` | Set to `1` to print verbose debug output |

Alert command environment variables available:

| Variable | Value |
|---|---|
| `HTTPPING_ALERT_TYPE` | `failure`, `slow`, `ssl_expired`, `ssl_expiring` |
| `HTTPPING_ALERT_ENDPOINT` | Display name of the endpoint |
| `HTTPPING_ALERT_MESSAGE` | Human-readable alert message |
| `HTTPPING_ALERT_URL` | The URL that triggered the alert |
| `HTTPPING_ALERT_TIMESTAMP` | ISO-8601 alert timestamp |

---

## 📋 Command Line Options

| Short | Long | Type | Default | Description |
|---|---|---|---|---|
| `-u` | `--url` | `string` | — | Single URL to ping (mutually exclusive with `--file`) |
| `-f` | `--file` | `path` | — | Path to batch endpoints YAML/JSON file |
| `-c` | `--config` | `path` | auto-discover | Path to httping config file |
| `-m` | `--mode` | `string` | `terminal` | Output mode: `terminal`, `json`, `csv` |
| `-o` | `--output` | `path` | stdout | Output file path |
| `-n` | `--count` | `number` | `0` | Number of ping rounds (0 = unlimited) |
| `-i` | `--interval` | `ms` | `1000` | Milliseconds between ping rounds |
| `-t` | `--timeout` | `ms` | `5000` | Request timeout in milliseconds |
| `-H` | `--header` | `key:value` | — | Add custom HTTP header (repeatable) |
| `-C` | `--no-color` | `bool` | `false` | Disable color output |
| `-q` | `--quiet` | `bool` | `false` | Suppress banner and summary |
| `-v` | `--verbose` | `bool` | `false` | Enable verbose debug output |
| — | `--insecure` | `bool` | `false` | Skip SSL certificate verification |
| — | `--json` | `bool` | `false` | Shorthand for `--mode json` |
| — | `--csv` | `bool` | `false` | Shorthand for `--mode csv` |
| `-V` | `--version` | `bool` | `false` | Show version number |
| `-h` | `--help` | `bool` | `false` | Show help |

---

## 📂 Endpoints File Format

Define multiple endpoints in a YAML file (`--file`):

```yaml
# ─── List form ────────────────────────────────────────────────────────────────
endpoints:
  - url: https://api.example.com/health
    name: API Health Check
    method: GET                # optional, default: HEAD

  - url: https://cdn.example.com/
    name: CDN Root
    method: HEAD

  - url: https://legacy.example.com/api/status
    name: Legacy API
    method: GET

# ─── Map form ─────────────────────────────────────────────────────────────────
endpoints:
  api-health:
    url: https://api.example.com/health
    method: GET
  cdn:
    url: https://cdn.example.com/
    method: HEAD
```

JSON format is also supported:

```json
{
  "endpoints": [
    { "url": "https://api.example.com/health", "name": "API Health" }
  ]
}
```

---

## 📁 Project Structure

```
httping/
├── README.md
├── LICENSE
├── Makefile
├── .gitignore
├── package.json
├── bin/
│   └── httping.js              # CLI entry point (executable)
├── src/
│   ├── lib/
│   │   ├── httping.js          # Core orchestrator (ping loop, SSL extraction)
│   │   ├── stats.js            # Rolling statistics tracker (avg/p50/p95/p99)
│   │   ├── output.js           # Output renderer (terminal/json/csv)
│   │   └── alerts.js           # Alert dispatcher (console/file/cmd/webhook)
│   └── utils/
│       ├── config.js           # YAML/JSON config file loader
│       └── endpoints.js        # Endpoint definition file loader
├── config/
│   ├── default.yaml            # Default configuration template
│   └── endpoints.yaml          # Sample endpoints file
├── test/
│   ├── httping.test.js        # Unit tests (Node.js built-in test runner)
│   └── fixtures/
│       ├── config.yaml
│       ├── endpoints-list.yaml
│       ├── endpoints-map.yaml
│       └── endpoints-bad.yaml
└── docs/
    └── ARCHITECTURE.md          # Internal design documentation
```

---

## 📝 CHANGELOG

All notable changes are documented here.

### [v1.0.0] — 2026-04-30

#### Added
- ✨ Initial release
- ✅ Single and batch endpoint HTTP(S) health checking via `HEAD` requests
- ✅ Latency metrics: avg, min, max, p50, p95, p99 over a rolling window
- ✅ SSL certificate monitoring: issuer, subject, valid-from/to, days-until-expiry
- ✅ SSL expiry alerting when cert expires within threshold (default: 14 days)
- ✅ Failure alerting after N consecutive failures (default: 3)
- ✅ Slow response alerting when latency exceeds threshold (default: 2000ms)
- ✅ Structured output modes: terminal (colorized), NDJSON, CSV
- ✅ Alert channels: console (stderr), local log file, shell command, HTTP webhook
- ✅ Alert deduplication: fires at most once per (type, url, calendar day)
- ✅ Auto-discovery of `httping.yaml` / `httping.yml` / `httping.json`
- ✅ Batch endpoint definitions in YAML (list form + map form) and JSON
- ✅ Custom HTTP headers via repeatable `--header` flag
- ✅ Comprehensive unit tests using Node.js built-in test runner
- ✅ Architecture documentation

---

## 📄 License

MIT License — see [LICENSE](LICENSE) for full details.

---

## 🙏 Acknowledgments

- [commander](https://github.com/tj/commander.js) — CLI argument parsing
- [chalk](https://github.com/chalk/chalk) — Terminal string styling
- [yaml](https://github.com/eemeli/yaml) — YAML parser (no native deps)
