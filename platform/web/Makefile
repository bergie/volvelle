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
ROM_NAMES := smoke
ROMS := $(foreach name,$(ROM_NAMES),$(ROM_DIR)/$(name)/$(name).rom)
ROM_INDEX := $(ROM_DIR)/index.json

.PHONY: all clean check

all: $(UXNASM_JS) $(ROMS) $(ROM_INDEX)

check: all
  
node test/smoke.test.mjs

clean:
  
rm -rf $(BUILD_DIR) $(ROMS) $(ROM_INDEX) $(wildcard $(ROM_DIR)/*/*.rom.sym)

$(UXNASM_JS): $(VENDOR_UXNASM)
  
@mkdir -p $(BUILD_DIR)
  
$(EMCC) $(VENDOR_UXNASM) -O2 -fno-strict-aliasing \
  
  
-sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=Uxnasm \
  
  
-sWASM_ASYNC_COMPILATION=0 -sINVOKE_RUN=0 -sNODERAWFS=1 -sENVIRONMENT=node \
  
  
-sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=2MB \
  
  
-sEXPORTED_RUNTIME_METHODS=callMain \
  
  
-o $(BUILD_DIR)/uxnasm.mjs
  
mv $(BUILD_DIR)/uxnasm.mjs $(UXNASM_JS)
  
mv $(BUILD_DIR)/uxnasm.wasm $(UXNASM_WASM)

$(ROM_DIR)/%.rom: $(ROM_DIR)/%.tal $(UXNASM_JS) $(UXNASM_WASM) tools/assemble.mjs
  
node tools/assemble.mjs $< $@

$(ROM_INDEX): $(ROMS) tools/rom-index.mjs
  
node tools/rom-index.mjs $(ROM_NAMES) > $@

serve:
  
python3 -m http.server 8000
