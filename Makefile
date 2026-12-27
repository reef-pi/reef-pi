SOURCEDIR=.
SOURCES = $(shell find $(SOURCEDIR) -name '*.go')
VERSION:=$(shell git describe --always --tags)
BINARY=bin/reef-pi
DETECT_RACE='-race'
GO_TEST_PACKAGES=$(shell go list -f '{{if or .TestGoFiles .XTestGoFiles}}{{.ImportPath}}{{end}}' ./...)

.PHONY:bin
bin:
	make go
	make build-ui

.PHONY:build-ui
build-ui:
	npm run build

.PHONY:go
go:
	go build -o $(BINARY) -ldflags "-s -w -X main.Version=$(VERSION)"  ./commands

.PHONY:pi
pi:
	env GOOS=linux GOARCH=arm go build -o $(BINARY) -ldflags "-s -w -X main.Version=$(VERSION)"  ./commands

.PHONY: pi-arm64
pi-arm64:
	env CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -o $(BINARY) -ldflags "-s -w -X main.Version=$(VERSION)" ./commands

.PHONY: pi-zero
pi-zero:
	env GOARM=6 GOOS=linux GOARCH=arm go build -o $(BINARY) -ldflags "-s -w -X main.Version=$(VERSION)"  ./commands

.PHONY:x86
x86:
	env GOOS=linux GOARCH=amd64 go build -o $(BINARY) -ldflags "-s -w -X main.Version=$(VERSION)"  ./commands

.PHONY: test
test:
	go test -count=1 -cover $(DETECT_RACE) $(GO_TEST_PACKAGES)

.PHONY: coverage
coverage:
	go test -race -coverprofile=coverage.txt -covermode=atomic $(GO_TEST_PACKAGES)

.PHONY: js-lint
js-lint:
	npm run js-lint

.PHONY: sass-lint
sass-lint:
	npm run sass-lint

.PHONY: install
install:
	npm ci

.PHONY: lint
lint:
	go fmt ./...
	goimports -w -local github.com/reef-pi/reef-pi -d ./controller ./drivers ./hal ./rpi
	go vet ./...

# lint-check fails instead of rewriting files, for CI.
.PHONY: lint-check
lint-check:
	@out="$$(gofmt -l .)"; if [ -n "$$out" ]; then echo "gofmt needed for:"; echo "$$out"; exit 1; fi
	@out="$$(goimports -l -local github.com/reef-pi/reef-pi ./controller ./drivers ./hal ./rpi)"; if [ -n "$$out" ]; then echo "goimports needed for:"; echo "$$out"; exit 1; fi
	go vet ./...

.PHONY: build
build: clean test bin

.PHONY: ui
ui:
	npm run ui

.PHONY: ui-dev
ui-dev:
	npm run ui-dev

.PHONY: common_deb
common_deb: ui api-doc _dist_layout

PI_DEB_ARCH ?= armhf

.PHONY: pi_deb
pi_deb: common_deb
	bundle exec fpm -t deb -s dir -a $(PI_DEB_ARCH) -n reef-pi -v $(VERSION) -m ranjib@linux.com --deb-systemd build/reef-pi.service --deb-recommends avahi-daemon -C dist  -p reef-pi-$(VERSION).deb .

.PHONY: x86_deb
x86_deb: common_deb
	bundle exec fpm -t deb -s dir -a amd64 -n reef-pi -v $(VERSION) -m ranjib@linux.com --deb-systemd build/reef-pi.service --deb-recommends avahi-daemon -C dist  -p reef-pi-$(VERSION).deb .

# Internal helper: populate dist/ from a pre-built ui/ and bin/reef-pi. Called by
# common_deb (via prerequisites) and pi_deb_prebuilt/x86_deb_prebuilt.
.PHONY: _dist_layout
_dist_layout:
	@test -d ui || (echo "ERROR: ui/ not found. Run 'make ui' or download the CI artifact." && exit 1)
	mkdir -p dist/var/lib/reef-pi/ui dist/usr/bin dist/etc/reef-pi dist/var/lib/reef-pi/images
	cp bin/reef-pi dist/usr/bin/reef-pi
	cp -r ui/* dist/var/lib/reef-pi/ui
	cp build/config.yaml dist/etc/reef-pi/config.yaml

.PHONY: pi_deb_prebuilt
pi_deb_prebuilt: _dist_layout
	bundle exec fpm -t deb -s dir -a $(PI_DEB_ARCH) -n reef-pi -v $(VERSION) -m ranjib@linux.com --deb-systemd build/reef-pi.service --deb-recommends avahi-daemon -C dist  -p reef-pi-$(VERSION).deb .

.PHONY: x86_deb_prebuilt
x86_deb_prebuilt: _dist_layout
	bundle exec fpm -t deb -s dir -a amd64 -n reef-pi -v $(VERSION) -m ranjib@linux.com --deb-systemd build/reef-pi.service --deb-recommends avahi-daemon -C dist  -p reef-pi-$(VERSION).deb .

.PHONY: clean
clean:
	-rm -rf *.deb
	-rm -rf dist
	-rm -rf ui
	-rm -rf bin/*
	-find jsx -iname __snapshots__ -print | xargs rm -rf
	-find . -name '*.db' -exec rm {} \;
	-find . -name '*.crt' -exec rm {} \;
	-find . -name '*.key' -exec rm {} \;

.PHONY: standard
standard:
	npm run js-lint

.PHONY: standard-fix
standard-fix:
	npm run standard

.PHONY: jest
jest:
	npm run jest

.PHONY: start-dev
start-dev:
ifeq ($(OS), Windows_NT)
	set DEV_MODE=1
	$(BINARY)
else
	DEV_MODE=1 $(BINARY)
endif

.PHONY: race
race:
	./scripts/race.sh 12

.PHONY: spec
spec:
	go generate ./controller/api/...

.PHONY: lint-spec
lint-spec:
	npx @redocly/cli lint openapi/openapi.yaml

.PHONY: serve-spec
serve-spec:
	npx @redocly/cli preview-docs openapi/openapi.yaml -p 8888

.PHONY: check-spec
check-spec:
	go generate ./controller/api/...
	git diff --exit-code controller/api/gen/

.PHONY: api-doc
api-doc:
	printf '%s\n' \
	'<!DOCTYPE html>' \
	'<html>' \
	'  <head>' \
	'    <meta charset="utf-8" />' \
	'    <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />' \
	'    <title>reef-pi API</title>' \
	'    <style>' \
	'      body { margin: 0; padding: 0; }' \
	'    </style>' \
	'  </head>' \
	'  <body>' \
	'    <redoc spec-url="/assets/openapi.yaml"></redoc>' \
	'    <script src="https://cdn.redoc.ly/redoc/latest/bundles/redoc.standalone.js"></script>' \
	'  </body>' \
	'</html>' > ui/assets/api.html
	cp openapi/openapi.yaml ui/assets/openapi.yaml

.PHONY: smoke
smoke:
	npm run smoke

.PHONY: a11y
a11y:
	npm run a11y

.PHONY: ui-audit
ui-audit:
	npm run ui-audit

.PHONY: perf-prepare
perf-prepare:
	npm run perf:prepare -- $(ARGS)

.PHONY: perf-desktop
perf-desktop:
	npm run perf:desktop -- $(ARGS)

.PHONY: perf-report
perf-report:
	npm run perf:report -- $(ARGS)

.PHONY: guide-screenshots
guide-screenshots:
	make go
	make ui
	make api-doc
	npx playwright test --project=guide-screenshots-desktop --project=guide-screenshots-mobile $(if $(GUIDE),front-end/e2e/guides/guide-0$(GUIDE).spec.js,)
	@echo "Guide screenshots written to docs/guides/*/images/"

.PHONY: integration-smoke
integration-smoke:
	npm run integration
