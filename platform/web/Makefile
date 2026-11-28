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
ROM_BINS := nebu calendar turye win7
ROMS := $(foreach name,$(ROM_NAMES),$(ROM_DIR)/$(name)/$(name).rom)
ROM_BIN_FILES := $(foreach name,$(ROM_BINS),$(ROM_DIR)/$(name)/$(name).rom)
ROM_INDEX := $(ROM_DIR)/index.json

# single-ROM PWA per bundled app (everything in the index except the launcher)
APP_IDS := smoke nebu calendar turye win7
APP_STAMP := apps/.stamp

.PHONY: all clean check serve

all: $(UXNASM_JS) $(ROMS) $(ROM_BIN_FILES) $(ROM_INDEX) $(APP_STAMP)

check: all
	node test/smoke.test.mjs
	node test/browser.test.mjs

# regenerate the single-ROM app PWAs when any ROM or its metadata changes
$(APP_STAMP): $(ROM_INDEX) tools/app-pwa.mjs js/rom-meta.js
	node tools/app-pwa.mjs
	touch $@

clean:
	rm -rf $(BUILD_DIR) $(ROMS) $(ROM_INDEX) $(APP_STAMP) apps \
		$(wildcard $(ROM_DIR)/*/*.rom.sym) 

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

$(ROM_INDEX): $(ROMS) $(ROM_BIN_FILES) tools/rom-index.mjs
	node tools/rom-index.mjs $(ROM_NAMES) $(ROM_BINS) > $@

# the launcher embeds the Atkinson Mono atlas as a local fragment (the lint
# harness resolves ~includes relative to the ROM directory only)
$(ROM_DIR)/launcher/font-atkinson-mono-8x16.tal: ../../vendor/volvelle-fonts/atkinson-mono-8x16.tal
	cp $< $@

$(ROM_DIR)/launcher/launcher.rom: $(ROM_DIR)/launcher/font-atkinson-mono-8x16.tal
