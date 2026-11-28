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
ROMS := $(foreach name,$(ROM_NAMES),$(ROM_DIR)/$(name)/$(name).rom)
ROM_INDEX := $(ROM_DIR)/index.json
FONT_UF1 := ../../vendor/volvelle-fonts/left-8.uf1

.PHONY: all clean check serve

all: $(UXNASM_JS) $(ROMS) $(ROM_INDEX)

check: all
	node test/smoke.test.mjs
	node test/browser.test.mjs

clean:
	rm -rf $(BUILD_DIR) $(ROMS) $(ROM_INDEX) $(wildcard $(ROM_DIR)/*/*.rom.sym) $(wildcard $(ROM_DIR)/*/font-*.tal)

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

# generated UFX-to-Uxntal fragments, kept next to the ROMs that include them
$(ROM_DIR)/%/font-left-8.tal: $(FONT_UF1) tools/ufx-to-tal.mjs
	cd $(dir $@) && node $(CURDIR)/tools/ufx-to-tal.mjs $(abspath $(FONT_UF1)) > $(notdir $@)

$(ROM_INDEX): $(ROMS) tools/rom-index.mjs
	node tools/rom-index.mjs $(ROM_NAMES) > $@

$(ROM_DIR)/launcher/launcher.rom: $(ROM_DIR)/launcher/font-left-8.tal
