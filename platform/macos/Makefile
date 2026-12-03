# Volvelle macOS platform — stage 0 (portable core bring-up)
#
# Plain POSIX Makefile build path (docs/platform_macos.md): the shared
# C core, the headless ROM runner, and the vendored assembler build with
# plain cc. No Xcode, no Cocoa, no SDL in this stage.
#
# uxnasm.c contains strict-aliasing UB that -O2 exposes, hence the flag
# (same as the web platform's vendored copy).

CC ?= cc
CFLAGS ?= -O2 -Wall -Wextra
BUILD := build
BIN := $(BUILD)/bin
UXNASM := $(BIN)/uxnasm
RUN := $(BIN)/volvelle-run

# ROM test corpus: repository lib/ tests, TAP via the AgentTest device (0xd0).
# ui-bisect/ui-layout/ui-text are excluded until their stale @ui-zp
# declarations catch up with the lib/ui.tal refactor (they fail the same
# way under the reference harness). Add them back when uxn_test passes.
LIB_TESTS := manifest menubar theme

.PHONY: all test clean

all: $(UXNASM) $(RUN)

$(BIN):
	mkdir -p $(BIN)

$(UXNASM): vendor/uxnasm/uxnasm.c | $(BIN)
	$(CC) $(CFLAGS) -fno-strict-aliasing -o $@ $<

$(RUN): src/volvelle-run.c src/core/uxn2_core.c src/core/uxn2_core.h | $(BIN)
	# console_deo_hb/lb are unused since upstream's own SDL layer stopped
	# wiring them; kept verbatim for upstream diff parity
	$(CC) $(CFLAGS) -Wno-unused-function -DVOLVELLE_NO_AUDIO -Isrc -o $@ src/volvelle-run.c src/core/uxn2_core.c

# assemble and run each corpus test in its own scratch working directory
# (the File device root is the process working directory)
test: all
	@set -e; \
	mkdir -p $(BUILD)/t; \
	roms=""; \
	for t in $(LIB_TESTS); do \
		$(UXNASM) ../../lib/$$t.test.tal $(BUILD)/$$t.rom; \
		roms="$$roms $$t"; \
	done; \
	for t in $$roms; do \
		mkdir -p $(BUILD)/t/$$t; \
		if (cd $(BUILD)/t/$$t && ../../bin/$(notdir $(RUN)) ../../$$t.rom); then \
			echo "PASS $$t"; \
		else \
			echo "FAIL $$t"; exit 1; \
		fi; \
	done

clean:
	rm -rf $(BUILD)
