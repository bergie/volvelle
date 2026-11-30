# Volvelle browser host build
#
# Assembles ROMs with the vendored official uxnasm, compiled to WebAssembly
# with Emscripten. No bundler: the PWA serves plain files from public/.
#
# Note: uxnasm.c contains strict-aliasing UB that -O2 exposes, hence the flag.

EMCC ?= emcc
ROM_DIR := roms
BUILD_DIR := build
VENDOR_UXNASM := vendor/uxnasm/uxnasm.c
UXNASM_JS := $(BUILD_DIR)/uxnasm.js
UXNASM_WASM := $(BUILD_DIR)/uxnasm.wasm
ROM_NAMES := smoke launcher
# built-in apps: ROMs vendored from their own repositories (see sync-apps)
ROM_BINS := edit calculator ui-gallery
# system chrome ROM: resident status strip, not launchable (excluded from
# the launcher index and the per-app PWA generation)
CHROME_ROMS := $(ROM_DIR)/status/status.rom
ROMS := $(foreach name,$(ROM_NAMES),$(ROM_DIR)/$(name)/$(name).rom)
ROM_BIN_FILES := $(foreach name,$(ROM_BINS),$(ROM_DIR)/$(name)/$(name).rom)
ROM_INDEX := $(ROM_DIR)/index.json

# where the vendored app ROMs come from (sibling repos of the volvelle repo,
# relative to platform/web; override APP_ROOT if your checkout differs)
APP_ROOT ?= ../../..
APP_SOURCES := edit=$(APP_ROOT)/edit/rom/edit.rom calculator=$(APP_ROOT)/calculator/bin/calculator.rom ui-gallery=$(APP_ROOT)/dist/ui-gallery.rom

# built-in apps developed in this repository live under apps/ at the repo root
REPO_ROOT := ../..

# single-ROM PWA per built-in app (everything in the index except the launcher)
APP_IDS := $(ROM_BINS)
APP_STAMP := apps/.stamp

.PHONY: all clean check serve sync-apps

all: $(UXNASM_JS) $(ROMS) $(CHROME_ROMS) $(ROM_BIN_FILES) $(ROM_INDEX) $(APP_STAMP)

check: all
	node test/smoke.test.mjs
	node test/browser.test.mjs

# refresh the vendored app ROMs from their source repositories and rebuild
# the index and app PWAs; run this after releasing a new app version
sync-apps:
	@for entry in $(APP_SOURCES); do \
		id=$${entry%%=*}; src=$${entry#*=}; \
		if [ -f "$${src}" ]; then \
			mkdir -p $(ROM_DIR)/$${id}; \
			cp "$${src}" $(ROM_DIR)/$${id}/$${id}.rom; \
			echo "synced $${id} from $${src}"; \
		else \
			echo "warning: $${src} not found (is the $${id} repo checked out?)"; \
		fi; \
	done
	@for entry in $(APP_SOURCES); do \
		id=$${entry%%=*}; src=$${entry#*=}; \
		graph=$$(dirname $${src})/../graphs/host.json; \
		if [ -f "$${graph}" ]; then \
			mkdir -p $(ROM_DIR)/$${id}/graphs; \
			cp "$${graph}" $(ROM_DIR)/$${id}/graphs/host.json; \
			echo "synced $${id} host graph from $${graph}"; \
		fi; \
	done
	@ids=""; for entry in $(APP_SOURCES); do \
		id=$${entry%%=*}; src=$${entry#*=}; \
		if [ -f "$$(dirname $${src})/../graphs/host.json" ]; then ids="$${ids}\"$${id}\","; fi; \
	done; \
	echo "{\"graphs\": [$${ids%,}]}" > $(ROM_DIR)/graphs.json
	node tools/rom-index.mjs $(ROM_NAMES) $(ROM_BINS) > $(ROM_INDEX)
	node tools/app-pwa.mjs
	rm -f $(APP_STAMP)

# regenerate the single-ROM app PWAs when any ROM or its metadata changes
$(APP_STAMP): $(ROM_INDEX) tools/app-pwa.mjs js/rom-meta.js
	node tools/app-pwa.mjs
	touch $@

clean:
	rm -rf $(BUILD_DIR) $(ROMS) $(CHROME_ROMS) $(ROM_INDEX) $(APP_STAMP) apps $(ROM_DIR)/graphs.json \
		$(wildcard $(ROM_DIR)/*/*.rom.sym) $(wildcard $(ROM_DIR)/*/graphs)

serve:
	python3 -m http.server 8000

$(UXNASM_JS): $(VENDOR_UXNASM)
	@mkdir -p $(BUILD_DIR)
	$(EMCC) $(VENDOR_UXNASM) -O2 -fno-strict-aliasing \
		-sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=Uxnasm \
		-sWASM_ASYNC_COMPILATION=0 -sINVOKE_RUN=0 \
		-sNODERAWFS=1 -sENVIRONMENT=node \
		-sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=2MB \
		-sEXPORTED_RUNTIME_METHODS=callMain \
		-o $(BUILD_DIR)/uxnasm.mjs
	mv $(BUILD_DIR)/uxnasm.mjs $(UXNASM_JS)
	mv $(BUILD_DIR)/uxnasm.wasm $(UXNASM_WASM)

# assemble with the ROM directory as cwd so both uxnasm (cwd-relative) and
# the pi-uxn lint harness (file-relative) resolve ~includes identically;
# ~included lib/*.tal files are tracked as dependencies of every ROM
ROM_LIBS := $(wildcard $(ROM_DIR)/*/lib/*.tal)
$(ROM_DIR)/%.rom: $(ROM_DIR)/%.tal $(ROM_LIBS) $(UXNASM_JS) $(UXNASM_WASM) tools/assemble.mjs
	cd $(dir $<) && node $(CURDIR)/tools/assemble.mjs $(notdir $<) $(notdir $@)

$(ROM_INDEX): $(ROM_BIN_FILES) tools/rom-index.mjs
	node tools/rom-index.mjs launcher $(ROM_BINS) > $@

# built-in app sources live in the repo-level apps/ directory; the web
# platform vendors their built ROMs under roms/ like the synced app ROMs.
# Assembling runs in the app's own directory so both the vendored uxnasm
# (cwd-relative ~includes) and the pi-uxn lint harness resolve them.
$(ROM_DIR)/launcher/launcher.rom: \
		$(REPO_ROOT)/apps/launcher/launcher.tal \
		$(wildcard $(REPO_ROOT)/apps/launcher/lib/*.tal) \
		$(REPO_ROOT)/lib/ui.tal \
		$(REPO_ROOT)/fonts/volvelle-fonts.tal \
		$(UXNASM_JS) $(UXNASM_WASM) tools/assemble.mjs
	cd $(REPO_ROOT)/apps/launcher && node $(CURDIR)/tools/assemble.mjs launcher.tal $(CURDIR)/$(ROM_DIR)/launcher/launcher.rom

$(ROM_DIR)/status/status.rom: \
		$(REPO_ROOT)/apps/status/status.tal \
		$(REPO_ROOT)/fonts/atkinson-mono-8x16.tal \
		$(UXNASM_JS) $(UXNASM_WASM) tools/assemble.mjs
	cd $(REPO_ROOT)/apps/status && node $(CURDIR)/tools/assemble.mjs status.tal $(CURDIR)/$(ROM_DIR)/status/status.rom
