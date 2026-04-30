.PHONY: install test lint clean sample help

help:
	@echo "httping make targets:"
	@echo "  make install   — install dependencies (npm install)"
	@echo "  make test      — run unit tests"
	@echo "  make clean     — remove node_modules and output files"
	@echo "  make sample    — ping httpbin.org as a quick sanity check"
	@echo "  make sample-json — ping with JSON output to /tmp/httping.json"

install:
	npm install

test:
	node --test test/*.test.js

lint:
	node --check src/**/*.js bin/*.js || true

clean:
	rm -rf node_modules
	rm -f /tmp/httping.json /tmp/httping.csv

sample:
	node ./bin/httping.js --url https://httpbin.org/status/200 --count 3 --interval 2000 --quiet

sample-json:
	node ./bin/httping.js --url https://httpbin.org/status/200 --count 3 --interval 1000 --mode json --output /tmp/httping.json --quiet

sample-file:
	node ./bin/httping.js --file ./config/endpoints.yaml --count 2 --interval 2000

.DEFAULT_GOAL := help
