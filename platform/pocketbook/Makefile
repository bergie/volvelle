# Volvelle PocketBook platform — phase 0 (toolchain validation)
#
# Plain POSIX Makefile (docs/platform_pocketbook.md "Build and deployment"):
# SDK-B288 cross-compile targets, the three phase-0 compile probes, and the
# InkView bincheck stub (the KOReader pattern: link-check against the SDK's
# libinkview.so at build time; the device provides the runtime copy).
#
# The SDK is never committed: sysroots/README.md is the recipe, and
# sysroots/sdk-b288/ is the gitignored local cache. The compiler binaries
# are x86_64 Linux ELF: run these targets inside the volvelle-pb Lima VM
# (Ubuntu 22.04, kernel 5.15; Debian 13's 6.12 kernel breaks Rosetta), with
# the repo mounted at the same path. The home mount is read-only, so BUILD
# defaults out of the tree: PB_BUILD=~/volvelle-build/pocketbook make
# or export PB_BUILD. CC is the SDK's clang driver wrapper.
ROOT := ../..
HOSTCC ?= cc
BUILD ?= $(PB_BUILD)
ifeq ($(strip $(BUILD)),)
BUILD := $(error no build dir: the repo mount is read-only in the VM; run with PB_BUILD=$$HOME/volvelle-build/pocketbook)
endif
SDK := sysroots/sdk-b288
# Verification inside the VM: the extracted tree's hgid (recorded in
# sysroots/README.md next to the tarball SHA-256, which only the mac-side
# fetch can check).
SDK_HGID := a58477e4a5e1 tip
SDK_URL := https://github.com/pocketbook/SDK_6.3.0/archive/refs/heads/6.5.tar.gz

# The target tuple matches the sysroot layout; the compiler is clang 7.
TARGET := arm-obreey-linux-gnueabi
CC := $(SDK)/usr/bin/clang
# C++1z language mode on GCC 6.3-era libstdc++: no C++17 library headers
# exist, and the vendored core uses none (verified: no <optional>/<variant>/
# <string_view> in vendor/microflo, vendor/microReticulum, vendor/Crypto).
CXXSTD := -std=c++1z
SYSDIR := $(SDK)/usr/$(TARGET)
SYSROOT := $(SYSDIR)/sysroot
# GCC 6.3's C++ headers live at a nonstandard path (no sysroot/usr/include/c++).
CPPINC := -isystem $(SYSDIR)/include/c++/6.3.0 \
	-isystem $(SYSDIR)/include/c++/6.3.0/$(TARGET) \
	-isystem $(SYSDIR)/include/c++/6.3.0/backward
# The bare clang driver does not self-configure for this target.
TFLAGS := --target=$(TARGET) --sysroot=$(SYSROOT) --gcc-toolchain=$(SDK)/usr
CFLAGS ?= -O2 -Wall -Wextra $(TFLAGS)
CXXFLAGS ?= -O2 -Wall -Wextra $(TFLAGS) $(CXXSTD) $(CPPINC)
# InkView: build-time link only (sysroots/README.md license conditions).
INKVIEW_LIBS := -L$(SYSROOT)/usr/local/lib -linkview

BIN := $(BUILD)/bin

.PHONY: all probe check clean sdk-check

all: probe

# --- SDK cache integrity ---------------------------------------------------

sdk-check:
	@test "$(shell cat $(SDK)/hgid 2>/dev/null)" = "$(SDK_HGID)" \
		&& echo "SDK-B288 revision OK ($(SDK_HGID))" \
		|| echo "SDK cache missing or wrong revision: fetch per sysroots/README.md"
	@test -x $(CC) && echo "SDK-B288 clang present" || echo "clang missing"

# --- Phase-0 probes (test/probe.c, test/probe.cpp, test/probe-inkview.c) ---

PROBE_DIR := $(BUILD)/probe

# --- The phase-0 .app: bare Uxn over InkView -------------------------------
# Sources: the InkView shell + the portable core (libuxn only at this phase;
# the host services arrive in phase 1).
CORE_DIR := ../macos/src/core
APP_SRCS := src/main.c src/renderer_inkview.c \
	$(CORE_DIR)/uxn2_core.c
APP_INCS := -Isrc -I../macos/src -I$(CORE_DIR)
APP_OBJS := $(patsubst %.c,$(PROBE_DIR)/%.o,$(notdir $(APP_SRCS)))

$(PROBE_DIR)/%.o: src/%.c | $(PROBE_DIR)
	$(CC) $(CFLAGS) $(APP_INCS) -c -o $@ $<

$(PROBE_DIR)/uxn2_core.o: $(CORE_DIR)/uxn2_core.c | $(PROBE_DIR)
	$(CC) $(CFLAGS) -DVOLVELLE_NO_AUDIO -I$(CORE_DIR) -c -o $@ $<

# The ROM ships beside the .app: volvelle.rom next to the binary on the
# applications path is the single-ROM default (SPEC.md §6.4). The VM-native
# assembler builds in the Lima guest; the macOS-built one is not executable
# there. HOSTCC builds it once into PB_BUILD/tools.
PB_TOOLS ?= $(BUILD)/tools
UXNASM := $(PB_TOOLS)/uxnasm

$(UXNASM): $(ROOT)/vendor/uxnasm/uxnasm.c | $(PB_TOOLS)
	$(HOSTCC) -O1 -o $@ $<

$(PB_TOOLS):
	mkdir -p $@

ROM := $(BUILD)/volvelle.rom

$(ROM): test/roms/phase0.tal | $(BUILD) $(UXNASM)
	$(UXNASM) $< $@

$(BUILD):
	mkdir -p $@

$(BUILD)/volvelle-pb.app: $(APP_OBJS) $(BINCHECK_STUB) | $(PROBE_DIR)
	$(CC) $(CFLAGS) -o $@ $(APP_OBJS) $(INKVIEW_LIBS)

app: $(BUILD)/volvelle-pb.app $(ROM)
	@echo ".app and volvelle.rom ready in $(BUILD)/ (PB_BUILD)"; echo "deploy: make deploy (DEPLOY_TARGET=usb copies by hand, or ssh target)"

probe: $(PROBE_DIR)/probe $(PROBE_DIR)/probe-cpp $(PROBE_DIR)/probe-inkview
	@file $(PROBE_DIR)/probe | grep -q 'ELF 32-bit LSB executable, ARM' \
		&& echo "probe: ARM ELF OK"

$(PROBE_DIR)/probe: test/probe.c | $(PROBE_DIR)
	$(CC) $(CFLAGS) -o $@ $<

$(PROBE_DIR)/probe-cpp: test/probe.cpp | $(PROBE_DIR)
	$(CC) $(CXXFLAGS) -o $@ $< -lstdc++

$(PROBE_DIR)/probe-inkview: test/probe-inkview.c | $(PROBE_DIR) $(BINCHECK_STUB)
	$(CC) $(CFLAGS) -o $@ $< $(INKVIEW_LIBS)

$(PROBE_DIR):
	mkdir -p $@

# --- InkView bincheck stub (KOReader pattern) ------------------------------
# The stub is the SDK's own libinkview.so copied into the local build cache:
# it validates the ABI at link time and is never committed or distributed.

BINCHECK_DIR := $(BUILD)/bincheck
BINCHECK_STUB := $(BINCHECK_DIR)/libinkview.so

$(BINCHECK_STUB): $(SYSROOT)/usr/local/lib/libinkview.so | $(BINCHECK_DIR)
	cp $< $@

$(BINCHECK_DIR) $(BIN):
	mkdir -p $@

# --- Device deployment (phase-0 smoketest helper) --------------------------
# Copy a built .app to the device over the developer channel, then start it
# from the Applications shelf. CHANNEL is ssh or a mounted USB path.

DEPLOY_TARGET ?= usb
APP := $(BUILD)/volvelle-probe.app

app-old: $(PROBE_DIR)/probe-inkview
	cp $(PROBE_DIR)/probe-inkview $(APP)

deploy: app
	@if [ "$(DEPLOY_TARGET)" = "usb" ]; then \
		echo "copy $(APP) to /mnt/ext1/applications/ on the device (USB mass storage)"; \
	else \
		scp $(APP) $(DEPLOY_TARGET):/mnt/ext1/applications/volvelle-probe.app; \
	fi

check: probe
	@qemu-arm -L $(SYSROOT) $(PROBE_DIR)/probe && \
	qemu-arm -L $(SYSROOT) $(PROBE_DIR)/probe-cpp && \
	echo "probes run under qemu-arm"

clean:
	rm -rf $(BUILD)
