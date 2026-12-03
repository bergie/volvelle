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
CLI := $(BIN)/volvelle-cli

# ROM test corpus: repository lib/ tests, TAP via the AgentTest device (0xd0).
# ui-bisect/ui-layout/ui-text are excluded until their stale @ui-zp
# declarations catch up with the lib/ui.tal refactor (they fail the same
# way under the reference harness). Add them back when uxn_test passes.
LIB_TESTS := manifest menubar theme
# platform-local conformance fixtures (parity-checked against uxn_test)
LOCAL_TESTS := opcode file
# runner-only fixture (argv delivery); runs last with console args
ARGS_ROM := args
# cli fixtures: stdin/stdout echo, dual-mode width detection
CLI_ROMS := echo dualmode

.PHONY: all test check clean

all: $(UXNASM) $(RUN) $(CLI)

$(BIN):
	mkdir -p $(BIN)

$(UXNASM): vendor/uxnasm/uxnasm.c | $(BIN)
	$(CC) $(CFLAGS) -fno-strict-aliasing -o $@ $<

$(RUN): src/volvelle-run.c src/core/uxn2_core.c src/core/uxn2_core.h | $(BIN)
	# console_deo_hb/lb are unused since upstream's own SDL layer stopped
	# wiring them; kept verbatim for upstream diff parity
	$(CC) $(CFLAGS) -Wno-unused-function -DVOLVELLE_NO_AUDIO -Isrc -o $@ src/volvelle-run.c src/core/uxn2_core.c

$(CLI): src/volvelle-cli.c src/core/uxn2_core.c src/core/uxn2_core.h | $(BIN)
	$(CC) $(CFLAGS) -Wno-unused-function -DVOLVELLE_NO_AUDIO -Isrc -o $@ src/volvelle-cli.c src/core/uxn2_core.c

# assemble and run each corpus test in its own scratch working directory
# (the File device root is the process working directory)
test: all
	@set -e; \
	mkdir -p $(BUILD)/t; \
	for t in $(LIB_TESTS); do \
		$(UXNASM) ../../lib/$$t.test.tal $(BUILD)/$$t.rom; \
	done; \
	for t in $(LOCAL_TESTS) $(ARGS_ROM); do \
		$(UXNASM) test/roms/$$t.test.tal $(BUILD)/$$t.rom; \
	done; \
	for t in $(CLI_ROMS); do \
		$(UXNASM) test/roms/$$t.rom.tal $(BUILD)/$$t.rom; \
	done; \
	for t in $(LIB_TESTS) $(LOCAL_TESTS); do \
		mkdir -p $(BUILD)/t/$$t; \
		if (cd $(BUILD)/t/$$t && ../../bin/volvelle-run ../../$$t.rom); then \
			echo "PASS $$t"; \
		else \
			echo "FAIL $$t"; exit 1; \
		fi; \
	done; \
	mkdir -p $(BUILD)/t/$(ARGS_ROM); \
	if (cd $(BUILD)/t/$(ARGS_ROM) && ../../bin/volvelle-run ../../$(ARGS_ROM).rom alpha beta); then \
		echo "PASS $(ARGS_ROM)"; \
	else \
		echo "FAIL $(ARGS_ROM)"; exit 1; \
	fi; \
	mkdir -p $(BUILD)/t/cli; \
	out=`echo hi | (cd $(BUILD)/t/cli && ../../bin/volvelle-cli ../../echo.rom)`; \
	if [ "$$out" = hi ]; then echo "PASS cli-echo"; else echo "FAIL cli-echo: got $$out"; exit 1; fi; \
	w=`./build/bin/volvelle-cli build/dualmode.rom`; \
	if [ "$$w" = w0000 ]; then echo "PASS cli-dualmode"; else echo "FAIL cli-dualmode: got $$w"; exit 1; fi; \
	wr=`./build/bin/volvelle-run build/dualmode.rom`; \
	if [ "$$wr" = w0200 ]; then echo "PASS runner-dualmode"; else echo "FAIL runner-dualmode: got $$wr"; exit 1; fi; \
	a=`./build/bin/volvelle-cli build/args.rom alpha beta`; \
	case "$$a" in *"ok 1 - args"*) echo "PASS cli-args";; *) echo "FAIL cli-args: got $$a"; exit 1;; esac

check: test
	node test/core.test.mjs

clean:
	rm -rf $(BUILD)
