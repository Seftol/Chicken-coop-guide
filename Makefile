.PHONY: build test check preview

build:
	python3 scripts/build.py

test:
	command -v node >/dev/null 2>&1 || { echo >&2 "node is required for the calculator parity tests. Install Node.js and run make test again."; exit 1; }
	python3 -m unittest discover -s tests -v

check: build test
	python3 scripts/linkcheck.py

preview: build
	python3 scripts/preview.py
