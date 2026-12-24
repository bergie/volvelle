# Volvelle macOS platform — stage 0 (portable core bring-up)
#
# Plain POSIX Makefile build path (docs/platform_macos.md): the shared
# C core, the headless ROM runner, and the vendored assembler build with
# plain cc. No Xcode, no Cocoa, no SDL in this stage.
#
# uxnasm.c contains strict-aliasing UB that -O2 exposes, hence the flag
# (same as the shared root build, which is the ROM source of truth:
# work doc #5).

CC ?= cc
CFLAGS ?= -O2 -Wall -Wextra
BUILD := build
BIN := $(BUILD)/bin
UXNASM := $(BIN)/uxnasm
RUN := $(BIN)/volvelle-run
CLI := $(BIN)/volvelle-cli

# ROMs come from the shared root build (work doc #5): the repo-root
# Makefile assembles every in-repo app once into build/roms/<id>/ and
# resolves external-repository ROMs; this Makefile copies those artifacts
# for bundling. The registry decides what ships on macOS.
ROOT := ../..
REGISTRY := $(ROOT)/apps/apps.rec
REG_AWK := $(ROOT)/scripts/registry.awk
REG_PLATFORM := macos
# every ROM the bundle ships, copied flat from the shared root build
MAC_IDS := $(shell awk -v what=all -v plat=$(REG_PLATFORM) -f $(REG_AWK) $(REGISTRY))
MAC_ROMS := $(foreach id,$(MAC_IDS),$(BUILD)/$(id).rom)

# ROM test corpus: repository lib/ tests, TAP via the AgentTest device (0xd0).
# ui-bisect/ui-layout/ui-text are excluded until their stale @ui-zp
# declarations catch up with the lib/ui.tal refactor (they fail the same
# way under the reference harness). Add them back when uxn_test passes.
BR_O := $(BUILD)/cocoa_bridge.o
ICON_O := $(BUILD)/icongen.o
TRAMP_O := $(BUILD)/trampoline.o
ICONGEN := $(BIN)/icongen

MANIFEST_O := $(BUILD)/manifest.o
$(MANIFEST_O): src/manifest.c src/manifest.h src/rom_meta.h | $(BIN)
	$(CC) $(CFLAGS) -Isrc -c -o $@ src/manifest.c

$(BR_O): src/cocoa_bridge.m src/cocoa_bridge.h src/manifest.h src/rom_meta.h $(MANIFEST_O) | $(BIN)
	$(CC) $(CFLAGS) -fobjc-arc -Isrc -c -o $@ src/cocoa_bridge.m

$(ICON_O): src/icongen.c src/icongen.h | $(BIN)
	$(CC) $(CFLAGS) -Isrc -c -o $@ src/icongen.c

$(TRAMP_O): src/trampoline.c src/trampoline.h src/icongen.h src/rom_meta.h | $(BIN)
	$(CC) $(CFLAGS) -Isrc -c -o $@ src/trampoline.c

# the iconset CLI: Apple-guideline tiles from a glyph + the user theme;
# the appearance default comes from the Cocoa bridge
$(ICONGEN): src/icongen_cli.c src/icongen.h $(ICON_O) $(BR_O) | $(BIN)
	$(CC) $(CFLAGS) -Isrc -framework Cocoa -o $@ src/icongen_cli.c $(ICON_O) $(BR_O) $(MANIFEST_O) src/rom_meta.c -lz

LIB_TESTS := manifest menubar theme context
# platform-local conformance fixtures (parity-checked against uxn_test)
LOCAL_TESTS := opcode file factotum resize
# runner-only fixture (argv delivery); runs last with console args
ARGS_ROM := args
# cli fixtures: stdin/stdout echo, dual-mode width detection
CLI_ROMS := echo dualmode
# host fixtures: restart-on-halt logging
# host fixtures: restart-on-halt logging, dual-VM compositing marker,
# full-shell hello app, clipboard bridge push/pull
HOST_ROMS := rebooter marker hello snarf-write snarf-read
# the graph-fixture app (stays alive so its host graph runs)
GRAPH_ROM := graphapp

# SDL2 availability gates the GUI host build; without it the portable
# core, runner and CLI still build and test
SDL_AVAIL := $(shell pkg-config --silence-errors --exists sdl2 && echo yes)
ifeq ($(SDL_AVAIL),yes)
SDL_CFLAGS := $(shell pkg-config --cflags sdl2)
SDL_LIBS := $(shell pkg-config --libs sdl2)
HOST := $(BIN)/volvelle-host
endif

MF := ../../vendor/microflo
AJ := ../../vendor/ArduinoJson
# Volvelle-owned platform components (C++/MicroFlo variant; the shared
# fbp-spec suites live in components/suites)
VO := ../../components/microflo
MF_OBJS := \
	$(BUILD)/mf_component.o \
	$(BUILD)/mf_packet.o \
	$(BUILD)/mf_microflo.o \
	$(BUILD)/mf_components.o \
	$(BUILD)/mf_register.o \
	$(BUILD)/mf_env.o \
	$(BUILD)/mf_graphloader.o
RNS := ../../vendor/microReticulum
RNS_INC := ../../vendor/MsgPack ../../vendor/ArxContainer ../../vendor/ArxTypeTraits ../../vendor/DebugLog ../../vendor/microStore/include
RNS_CPP := $(shell find $(RNS) -name '*.cpp')
RNS_C := $(shell find $(RNS) -name '*.c')
CRYPTO_CPP := $(shell find ../../vendor/Crypto -name '*.cpp')
RNS_LIB := $(BUILD)/libmicroReticulum.a
CRYPTO_LIB := $(BUILD)/libCrypto.a
RNS_CFLAGS := -O2 -std=c++17 -I$(RNS) $(addprefix -I,$(RNS_INC)) -I../../vendor/ArduinoJson/src -I../../vendor/Crypto -DUSTORE_USE_UNIVERSALFS -DUSTORE_USE_POSIXFS

# Vendored RRCP (spool/sync over RNS) + Dacar (capability tokens): the
# single-transport-owner spool daemon's core (docs/platform_macos.md).
RRCP := ../../vendor/rrcp
DACAR := ../../vendor/dacar
RRCP_CPP := $(shell find $(RRCP)/src -name '*.cpp' -o -name '*.c')
DACAR_CPP := $(shell find $(DACAR)/src -name '*.cpp' -o -name '*.c')
RRCP_LIB := $(BUILD)/librrcp.a
DACAR_LIB := $(BUILD)/libdacar.a
RRCP_CFLAGS := $(RNS_CFLAGS) -I$(RRCP)/src -I$(DACAR)/src
CXX ?= c++
CXXFLAGS ?= -O2 -std=c++17 -I$(MF)/src -I$(MF)/test_fbpspec -I$(AJ)/src -I$(VO) -Isrc -I$(RNS) $(addprefix -I,$(RNS_INC)) -I../../vendor/Crypto -I../../vendor/rrcp/src -I../../vendor/dacar/src -DUSTORE_USE_UNIVERSALFS -DUSTORE_USE_POSIXFS -DMICROFLO_MAX_COMPONENTS=96

$(BUILD)/mf_%.o: $(MF)/src/microflo/%.cpp | $(BUILD)
	$(CXX) $(CXXFLAGS) -c -o $@ $<

$(BUILD)/mf_components.o: $(MF)/src/components/components.cpp $(MF)/src/components/*.hpp $(MF)/src/microflo/component.hpp | $(BUILD)
	$(CXX) $(CXXFLAGS) -c -o $@ $<

$(BUILD)/mf_register.o: $(VO)/register.cpp $(VO)/storage.hpp $(VO)/clock.hpp $(VO)/mailbox.hpp $(VO)/rns.hpp $(VO)/rrcp.hpp $(VO)/math_ext.hpp $(VO)/rrcp_sync.hpp $(VO)/volvelle_env.h | $(BUILD)
	$(CXX) $(CXXFLAGS) -c -o $@ $<

$(BUILD)/mf_env.o: $(VO)/volvelle_env.c $(VO)/volvelle_env.h | $(BUILD)
	$(CC) $(CFLAGS) -I$(VO) -c -o $@ $<

$(BUILD)/mf_graphloader.o: $(MF)/src/microflo/graphloader.cpp | $(BUILD)
	$(CXX) $(CXXFLAGS) -c -o $@ $<

$(BUILD)/fs_port_posix.o: src/fs_port_posix.c src/fs_port_posix.h $(VO)/volvelle_env.h | $(BUILD)
	$(CC) $(CFLAGS) -I$(VO) -Isrc -c -o $@ src/fs_port_posix.c

# Vendored microReticulum + Crypto: static archives (the transport layer
# shared with the future T-Deck build; see vendor/*/VENDOR.md). The C
# sources (heatshrink, tlsf) compile with cc; everything else is C++.
$(CRYPTO_LIB): $(CRYPTO_CPP) | $(BUILD)
	@rm -rf $(BUILD)/crypto-objs && mkdir -p $(BUILD)/crypto-objs
	@for f in $(CRYPTO_CPP); do \
		$(CXX) $(RNS_CFLAGS) -c -o $(BUILD)/crypto-objs/$$(basename $$f .cpp).o $$f || exit 1; \
	done
	ar rcs $@ $(BUILD)/crypto-objs/*.o

$(DACAR_LIB): $(DACAR_CPP) | $(BUILD)
	@rm -rf $(BUILD)/dacar-objs && mkdir -p $(BUILD)/dacar-objs
	@for f in $(DACAR_CPP); do \
		$(CXX) $(RRCP_CFLAGS) -c -o $(BUILD)/dacar-objs/$$(basename $$f .cpp).o $$f || exit 1; \
	done
	ar rcs $@ $(BUILD)/dacar-objs/*.o

$(RRCP_LIB): $(RRCP_CPP) | $(BUILD)
	@rm -rf $(BUILD)/rrcp-objs && mkdir -p $(BUILD)/rrcp-objs
	@for f in $(RRCP_CPP); do \
		$(CXX) $(RRCP_CFLAGS) -c -o $(BUILD)/rrcp-objs/$$(basename $$f .cpp).o $$f || exit 1; \
	done
	ar rcs $@ $(BUILD)/rrcp-objs/*.o

$(RNS_LIB): $(RNS_CPP) $(RNS_C) | $(BUILD)
	@rm -rf $(BUILD)/rns-objs && mkdir -p $(BUILD)/rns-objs
	@for f in $(RNS_C); do \
		$(CC) $(CFLAGS) -I$(RNS) -c -o $(BUILD)/rns-objs/c_$$(basename $$f .c).o $$f || exit 1; \
	done
	@for f in $(RNS_CPP); do \
		$(CXX) $(RNS_CFLAGS) -c -o $(BUILD)/rns-objs/$$(basename $$f .cpp).o $$f || exit 1; \
	done
	ar rcs $@ $(BUILD)/rns-objs/*.o

.PHONY: all test check app bridge dmg clean

$(BUILD):
	mkdir -p $(BUILD)

all: $(UXNASM) $(RUN) $(CLI) $(HOST) $(ICONGEN) $(MAC_ROMS) $(BUILD)/volvelle.chr $(BUILD)/volvelle-app.stamp

$(BIN):
	mkdir -p $(BIN)

$(UXNASM): ../../vendor/uxnasm/uxnasm.c | $(BIN)
	$(CC) $(CFLAGS) -fno-strict-aliasing -o $@ $<

.PHONY: root-roms
root-roms:
	$(MAKE) -C $(ROOT) all

# copy the shared ROMs flat (the bundle layout) from build/roms/<id>/<id>.rom;
# explicit per-id rules — a pattern rule here would need two % in its
# prerequisite pattern, which stock make rejects
define ROM_COPY
$(BUILD)/$(1).rom: root-roms
	cp $(ROOT)/build/roms/$(1)/$(1).rom $$@
endef
$(foreach id,$(MAC_IDS),$(eval $(call ROM_COPY,$(id))))

FT_O := $(BUILD)/factotum.o
$(FT_O): src/factotum.cpp src/factotum.h src/core/uxn2_core.h $(RNS_LIB) $(CRYPTO_LIB) $(DACAR_LIB) | $(BUILD)
	$(CXX) $(CXXFLAGS) -c -o $@ src/factotum.cpp

$(RUN): src/volvelle-run.c src/core/uxn2_core.c src/core/uxn2_core.h $(FT_O) $(RNS_LIB) $(CRYPTO_LIB) $(DACAR_LIB) | $(BIN)
	# console_deo_hb/lb are unused since upstream's own SDL layer stopped
	# wiring them; kept verbatim for upstream diff parity. C sources
	# compile with CC, the C++ factotum link pulls libc++.
	$(CC) $(CFLAGS) -Wno-unused-function -DVOLVELLE_NO_AUDIO -Isrc -c -o $(BUILD)/run-main.o src/volvelle-run.c
	$(CC) $(CFLAGS) -Wno-unused-function -DVOLVELLE_NO_AUDIO -Isrc -c -o $(BUILD)/run-core.o src/core/uxn2_core.c
	$(CXX) $(CXXFLAGS) -Isrc -o $@ $(BUILD)/run-main.o $(BUILD)/run-core.o $(FT_O) $(RNS_LIB) $(CRYPTO_LIB) $(DACAR_LIB) -lc++ -lz

$(CLI): src/volvelle-cli.c src/core/uxn2_core.c src/core/uxn2_core.h src/trampoline.h $(TRAMP_O) $(ICON_O) $(MANIFEST_O) $(BUILD)/deeplink.o | $(BIN)
	$(CC) $(CFLAGS) -Wno-unused-function -DVOLVELLE_NO_AUDIO -Isrc -o $@ src/volvelle-cli.c src/rom_meta.c $(TRAMP_O) $(ICON_O) $(MANIFEST_O) $(BUILD)/deeplink.o src/core/uxn2_core.c -lz

# the host builds the core WITH audio (SDL headers reachable); the status
# VM is a second instance of the same TU with prefixed symbols
# (src/core/instance.h) and no audio, linked as a separate object
CORE_O := $(BUILD)/uxn2_core.o
ST_O := $(BUILD)/status_core.o

$(CORE_O): src/core/uxn2_core.c src/core/uxn2_core.h | $(BIN)
	$(CC) $(CFLAGS) -Wno-unused-function $(SDL_CFLAGS) -Isrc -c -o $@ src/core/uxn2_core.c

$(ST_O): src/core/uxn2_core.c src/core/uxn2_core.h src/core/instance.h | $(BIN)
	$(CC) $(CFLAGS) -Wno-unused-function -DVOLVELLE_NO_AUDIO -DVOLVELLE_INSTANCE_PREFIX=st_ -Isrc -c -o $@ src/core/uxn2_core.c

# the Cocoa bridge compiles separately (mixed C + ObjC in one link line
# would need -x none gymnastics); icongen is shared by the host and the
# iconset CLI

HG_O := $(BUILD)/host_graph.o
RNSH_O := $(BUILD)/rns_host.o
RNSNODE_O := $(BUILD)/rns_node.o
$(RNSNODE_O): src/rns_node.cpp src/rns_node.h src/rns_host.h $(VO)/volvelle_env.h $(RRCP_LIB) | $(BUILD)
	$(CXX) $(CXXFLAGS) -c -o $@ src/rns_node.cpp
UDPI_O := $(BUILD)/udpinterface.o
$(RNSH_O): src/rns_host.cpp src/rns_host.h src/UDPInterface.h $(VO)/volvelle_env.h | $(BUILD)
	$(CXX) $(CXXFLAGS) -c -o $@ src/rns_host.cpp

$(UDPI_O): src/UDPInterface.cpp src/UDPInterface.h | $(BUILD)
	$(CXX) $(CXXFLAGS) -c -o $@ src/UDPInterface.cpp

$(HG_O): src/host_graph.cpp src/host_graph.h src/fs_port_posix.h src/clock_port_posix.h $(VO)/volvelle_env.h $(BUILD)/fs_port_posix.o $(BUILD)/clock_port_posix.o | $(BUILD)
	$(CXX) $(CXXFLAGS) -c -o $@ $<

$(BUILD)/clock_port_posix.o: src/clock_port_posix.c src/clock_port_posix.h $(VO)/volvelle_env.h | $(BUILD)
	$(CC) $(CFLAGS) -I$(VO) -Isrc -c -o $@ src/clock_port_posix.c

$(BUILD)/frame_state.o: src/frame_state.c src/frame_state.h | $(BUILD)
	$(CC) $(CFLAGS) -Isrc -c -o $@ src/frame_state.c

$(BUILD)/context.o: src/context.c src/context.h | $(BUILD)
	$(CC) $(CFLAGS) -Isrc -c -o $@ src/context.c

$(BUILD)/notify.o: src/notify.c src/notify.h | $(BUILD)
	$(CC) $(CFLAGS) -Isrc -c -o $@ src/notify.c

$(BUILD)/mouse_map.o: src/mouse_map.c src/mouse_map.h | $(BUILD)
	$(CC) $(CFLAGS) -Isrc -c -o $@ src/mouse_map.c

$(BUILD)/deeplink.o: src/deeplink.c src/deeplink.h | $(BUILD)
	$(CC) $(CFLAGS) -c -o $@ src/deeplink.c

$(BUILD)/host_core.o: src/host_core.c src/host_core.h src/sys_tree.h src/context.h src/notify.h src/factotum.h | $(BUILD)
	$(CC) $(CFLAGS) -I$(VO) -Isrc -c -o $@ src/host_core.c

$(HOST): src/volvelle-host.c src/sys_tree.h src/sys_tree.c src/policy.h src/policy.c src/clipboard.h src/clipboard.c src/status_vm.c src/status_vm.h src/renderer_sdl2.c src/renderer_dummy.c src/renderer.h src/rom_meta.c src/rom_meta.h src/trampoline.h src/cocoa_bridge.h src/deeplink.h src/host_graph.h src/rns_host.h src/UDPInterface.h src/manifest.h src/rns_node.h src/factotum.h src/context.h src/notify.h src/mouse_map.h src/host_core.h $(MANIFEST_O) $(HG_O) $(RNSH_O) $(UDPI_O) $(BUILD)/fs_port_posix.o $(BUILD)/frame_state.o $(BUILD)/context.o $(BUILD)/notify.o $(BUILD)/mouse_map.o $(BUILD)/deeplink.o $(BUILD)/host_core.o $(RNSNODE_O) $(FT_O) $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB) $(CORE_O) $(ST_O) $(BR_O) $(ICON_O) $(TRAMP_O) $(MF_OBJS) | $(BIN)
	$(CC) $(CFLAGS) $(SDL_CFLAGS) -I$(VO) -Isrc -o $@ src/volvelle-host.c src/sys_tree.c src/policy.c src/clipboard.c src/status_vm.c src/renderer_sdl2.c src/renderer_dummy.c src/rom_meta.c $(MANIFEST_O) $(HG_O) $(RNSH_O) $(UDPI_O) $(BUILD)/fs_port_posix.o $(BUILD)/frame_state.o $(BUILD)/context.o $(BUILD)/notify.o $(BUILD)/mouse_map.o $(BUILD)/deeplink.o $(BUILD)/host_core.o $(BUILD)/clock_port_posix.o $(RNSNODE_O) $(FT_O) $(CORE_O) $(ST_O) $(BR_O) $(ICON_O) $(TRAMP_O) $(MF_OBJS) $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB) -lc++ -lz $(SDL_LIBS)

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
	for t in $(CLI_ROMS) $(HOST_ROMS) $(GRAPH_ROM); do \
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
	case "$$a" in *"ok 1 - args"*) echo "PASS cli-args";; *) echo "FAIL cli-args: got $$a"; exit 1;; esac; \
	./build/bin/uxnasm test/roms/transport.test.tal $(BUILD)/transport.rom >/dev/null; \
	python3 test/transport-echo.py > $(BUILD)/t/transport-port & tp=$$!; sleep 1; tpport=`head -1 $(BUILD)/t/transport-port`; \
	mkdir -p $(BUILD)/t/transport/state; \
	printf 'grant rom=%s cap=transport,transport-local\n' `shasum -a 256 $(BUILD)/transport.rom | awk '{print $$1}'` > $(BUILD)/t/transport/state/policy.conf; \
	tr=`cd $(BUILD)/t/transport && timeout 60 ../../bin/volvelle-host --renderer dummy --no-rns --status none --restarts 0 ../../transport.rom "nc 127.0.0.1 $$tpport"`; \
	case "$$tr" in *"ok 1 - roundtrip"*"ok 7 - resolve"*) echo "PASS transport";; *) echo "FAIL transport: got $$tr"; kill $$tp 2>/dev/null; exit 1;; esac; \
	kill $$tp 2>/dev/null; wait 2>/dev/null; \
	./build/bin/uxnasm test/roms/denial.test.tal $(BUILD)/denial.rom >/dev/null; \
	mkdir -p $(BUILD)/t/denial; \
	if (cd $(BUILD)/t/denial && ../../bin/volvelle-host --renderer dummy --no-rns --status none --restarts 0 ../../denial.rom); then \
		echo "PASS denial"; \
	else \
		echo "FAIL denial"; exit 1; \
	fi; \
	mkdir -p $(BUILD)/t/rebooter; \
	if (cd $(BUILD)/t/rebooter && rm -f restarts.txt && ../../bin/volvelle-host --renderer dummy --no-rns --restarts 2 ../../rebooter.rom && [ `wc -c < restarts.txt | tr -d ' '` -eq 3 ]); then \
		echo "PASS host-restarts"; \
	else \
		echo "FAIL host-restarts"; exit 1; \
	fi; \
	mkdir -p $(BUILD)/t/rebooter-sdl; \
	if (cd $(BUILD)/t/rebooter-sdl && rm -f restarts.txt && SDL_VIDEODRIVER=dummy ../../bin/volvelle-host --renderer sdl --no-rns --restarts 1 --status ../../status.rom ../../rebooter.rom >/dev/null 2>&1 && [ `wc -c < restarts.txt | tr -d ' '` -eq 2 ]); then \
		echo "PASS host-sdl-restarts"; \
	else \
		echo "FAIL host-sdl-restarts"; exit 1; \
	fi; \
	mkdir -p $(BUILD)/t/marker; \
	if (cd $(BUILD)/t/marker && rm -f comp.rgba && ../../bin/volvelle-host --renderer dummy --no-rns --restarts 1 --status ../../status.rom --dump comp.rgba ../../marker.rom); then \
		echo "PASS host-marker"; \
	else \
		echo "FAIL host-marker"; exit 1; \
	fi; \
	mkdir -p $(BUILD)/t/shell/apps; \
	if (cd $(BUILD)/t/shell && rm -f launched.txt launch && cp ../../hello.rom apps/hello.rom && printf hello > launch && ../../bin/volvelle-host --renderer dummy --no-rns --restarts 1 --status ../../status.rom --launcher ../../launcher.rom --apps apps --shell && [ "`cat apps/hello/launched.txt`" = hello! ] && [ ! -f launch ] && grep -q hello apps.txt ); then \
		echo "PASS host-shell"; \
	else \
		echo "FAIL host-shell"; exit 1; \
	fi; \
	mkdir -p $(BUILD)/t/graphapp/apps/graphapp/graphs; \
	if (cd $(BUILD)/t/graphapp && rm -rf apps/graphapp/.kv launch launched.txt && cp ../../hello.rom apps/graphapp.rom && cp ../../../test/roms/graphapp.graph.json apps/graphapp/graphs/host.json && printf graphapp > launch && ../../bin/volvelle-host --renderer dummy --no-rns --restarts 1 --status ../../status.rom --launcher ../../launcher.rom --apps apps --shell >/dev/null 2>&1 && test "`tail -c +2 apps/graphapp/.kv/boot/graph`" = hello-from-the-graph); then \
		echo "PASS host-graph"; \
	else \
		echo "FAIL host-graph"; exit 1; \
	fi; \
	mkdir -p $(BUILD)/t/rnshost/apps/graphapp/graphs; \
	if (cd $(BUILD)/t/rnshost && rm -rf apps/graphapp/.kv sys launch && cp ../../graphapp.rom apps/graphapp.rom && cp ../../../test/roms/graphapp.graph.json apps/graphapp/graphs/host.json && printf graphapp > launch && (../../bin/rns-loopback recv 42621 42620 >/dev/null 2>&1 & p=$$!; sleep 1; VOLVELLE_NO_SHARED_INSTANCE=1 VOLVELLE_TEST_STAMP_COST=1 timeout 12 ../../bin/volvelle-host --renderer dummy --restarts -1 --status none --launcher launcher.rom --apps apps --shell >/dev/null 2>&1; sleep 1; kill $$p 2>/dev/null; wait $$p; echo $$? > peer.rc) && [ "`cat peer.rc`" = 0 ] && [ "`tail -c +2 apps/graphapp/.kv/boot/graph`" = hello-from-the-graph ]); then \
		echo "PASS host-rns"; \
	else \
		echo "FAIL host-rns"; exit 1; \
	fi; \
	mkdir -p $(BUILD)/t/sd31; \
	if (cd $(BUILD)/t/sd31 && rm -rf R && ../../bin/volvelle-host --headless --no-rns --root R --single-rom $(CURDIR)/build/rebooter.rom --restarts 1 >/dev/null 2>&1 && test -d R/sys && test -f R/restarts.txt && [ `wc -c < R/restarts.txt | tr -d ' '` -eq 2 ]); then \
		echo "PASS host-sd31-root"; \
	else \
		echo "FAIL host-sd31-root"; exit 1; \
	fi; \
	if (cd $(BUILD)/t/sd31 && rm -rf R2 && mkdir R2; cd R2; \
		$(CURDIR)/build/bin/volvelle-host --headless --no-rns --single-rom $(CURDIR)/build/rebooter.rom --restarts -1 >/dev/null 2>&1 & p=$$!; sleep 2; kill -TERM $$p 2>/dev/null; wait $$p; st=$$?; \
		test $$st -eq 0 && test -f restarts.txt && [ `wc -c < restarts.txt | tr -d ' '` -gt 1 ]); then \
		echo "PASS host-sd31-term"; \
	else \
		echo "FAIL host-sd31-term"; exit 1; \
	fi; \
	# §2.6 crash safety: a kill -9 mid-run leaves every completed write
	# durable (each File write DEO2 flushes) and the boot state consistent;
	# the relaunch appends cleanly with no torn lines
	mkdir -p $(BUILD)/t/crash; \
	if (cd $(BUILD)/t/crash && rm -f launched.txt hello.rom && cp ../../hello.rom hello.rom; \
		$(CURDIR)/build/bin/volvelle-host --headless --no-rns --single-rom hello.rom --restarts -1 >/dev/null 2>&1 & p=$$!; sleep 3; kill -9 $$p 2>/dev/null; wait $$p 2>/dev/null; \
		$(CURDIR)/build/bin/volvelle-host --headless --no-rns --single-rom hello.rom --restarts 0 >/dev/null 2>&1; \
		test -s launched.txt && awk '!/^hello!$$/ {bad=1} END {exit bad}' launched.txt); then \
		echo "PASS host-crash"; \
	else \
		echo "FAIL host-crash"; exit 1; \
	fi

# Volvelle.app bundle: the shell binary plus bundled system ROMs. The
# Info.plist registers the org.volvelle.uxn-rom UTI (*.rom) and the
# volvelle:// URL scheme; the binary detects bundle mode and moves the
# ROM working root to the Volvelle data root.
APP := build/Volvelle.app
ROMDIRS := $(BUILD)/Volvelle.app/Contents/Resources/roms

app: all $(BUILD)/volvelle-app.stamp

# stamp the bundle version with the build time so Launch Services sees a
# changed bundle on every build (icon caches key on it)
VERSION_STAMP := $(shell date +%Y%m%d%H%M%S)

# the bundle rebuilds off a stamp: $(APP) is a directory, and make
# does not notice content changes inside it (the stale-binary trap)
$(BUILD)/volvelle-app.stamp: Info.plist $(HOST) $(CLI) $(MAC_ROMS) $(BUILD)/Volvelle.icns | $(BIN)
	rm -rf $(APP)
	mkdir -p $(APP)/Contents/MacOS $(ROMDIRS)
	cp Info.plist $(APP)/Contents/Info.plist
	plutil -replace CFBundleVersion -string $(VERSION_STAMP) $(APP)/Contents/Info.plist
	plutil -replace CFBundleShortVersionString -string 100K-$(VERSION_STAMP) $(APP)/Contents/Info.plist
	cp $(HOST) $(APP)/Contents/MacOS/volvelle-host
	cp $(CLI) $(APP)/Contents/MacOS/volvelle-cli
	cp $(MAC_ROMS) $(ROMDIRS)/
	mkdir -p $(APP)/Contents/Resources/fonts
	cp ../../fonts/atkinson*.uf* ../../fonts/ceva*.uf* $(APP)/Contents/Resources/fonts/
	cp ../../fonts/atkinson-8x16.tal ../../fonts/atkinson-mono-8x16.tal $(APP)/Contents/Resources/fonts/
	cp ../../fonts/atkinson-16x24.tal ../../fonts/atkinson-mono-16x24.tal $(APP)/Contents/Resources/fonts/
	cp ../../fonts/ceva-16x16.tal ../../fonts/ceva-24x24.tal $(APP)/Contents/Resources/fonts/
	cp ../../assets/volvelle-24x24.chr $(APP)/Contents/Resources/volvelle.chr
	cp $(BUILD)/Volvelle.icns $(APP)/Contents/Resources/Volvelle.icns
	@codesign --force --deep --sign - $(APP) 2>/dev/null || true
	@touch $@
	@echo "built $(APP)"

# Apple-guideline icon: the HIG squircle with the volvelle glyph, colored
# from ~/.theme when the user has one, else the HIG built-ins for the
# current system appearance (icongen resolves the theme itself)
$(BUILD)/volvelle.chr: ../../assets/volvelle-24x24.chr | $(BUILD)
	cp $< $@

$(BUILD)/Volvelle.icns: $(ICONGEN) ../../assets/volvelle-24x24.chr | $(BIN)
	$(ICONGEN) --glyph ../../assets/volvelle-24x24.chr --icns $@

# Vendored MicroFlo: the shared C++ FBP runtime (see vendor/microflo/VENDOR.md).
# The pure component layer (component/packet/registry/components) compiles
# standalone; the fbp-spec runner additionally needs ArduinoJson to parse
# the shared suites. Both are vendored at the repo root so the future
# ESP32/Android builds reuse the same copies.

# Cross-runtime conformance: MicroFlo's shared fbp-spec runner executes
# the SAME suite JSON files the web platform's JS runner runs
# (platform/web/noflo/spec, components.md §10). A component contract
# change must keep both runners green.
FBPSPEC := $(BIN)/fbpspec-cross
# the fbpspec runner embeds the compiler graph (upstream graphs/recparse2.fbp.json
# generated to a translation unit by tools/recparse_graph_cpp.py)
$(MF)/test_fbpspec/recparse_graph.cpp: $(MF)/tools/recparse2.fbp.json $(MF)/tools/recparse_graph_cpp.py
	python3 $(MF)/tools/recparse_graph_cpp.py $(MF)/tools/recparse2.fbp.json $(MF)/test_fbpspec/recparse_graph.cpp

$(FBPSPEC): $(MF)/test_fbpspec/test_fbpspec.cpp $(MF)/test_fbpspec/Runner.hpp $(MF)/test_fbpspec/RecCompiler.hpp $(MF)/test_fbpspec/recparse_graph.cpp $(MF_OBJS) $(BUILD)/fs_port_posix.o $(BUILD)/clock_port_posix.o $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB) | $(BIN)
	$(CXX) $(CXXFLAGS) -I$(MF)/test_fbpspec -I$(MF)/tools -o $@ $(MF)/test_fbpspec/test_fbpspec.cpp $(MF)/test_fbpspec/recparse_graph.cpp $(MF_OBJS) $(BUILD)/fs_port_posix.o $(BUILD)/clock_port_posix.o $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB)

# The volvelle-owned component groups: same suite dialect, volvelle suites
FBPSPEC_VOLVELLE := $(BIN)/fbpspec-volvelle
$(FBPSPEC_VOLVELLE): test/fbpspec-volvelle.cpp $(MF)/test_fbpspec/recparse_graph.cpp $(MF_OBJS) $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB) | $(BIN)
	$(CXX) $(CXXFLAGS) -I$(MF)/test_fbpspec -I$(MF)/tools -o $@ test/fbpspec-volvelle.cpp $(MF)/test_fbpspec/recparse_graph.cpp $(MF_OBJS) $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB)

# Runner-specific storage/* conformance over a real POSIX working root
# (the C++ mirror of platform/web/test/storage.test.mjs; the shared
# suites stay filesystem-free per components.md §10)
STORAGE_NATIVE := $(BIN)/storage-native
$(STORAGE_NATIVE): test/storage-native.cpp $(MF_OBJS) $(BUILD)/fs_port_posix.o src/fs_port_posix.h $(RRCP_LIB) $(DACAR_LIB) | $(BIN)
	$(CXX) $(CXXFLAGS) -o $@ test/storage-native.cpp $(MF_OBJS) $(BUILD)/fs_port_posix.o $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB)

RNS_LOOPBACK := $(BIN)/rns-loopback
$(RNS_LOOPBACK): test/rns-loopback.cpp src/rns_host.cpp src/rns_host.h src/UDPInterface.h src/UDPInterface.cpp $(RNS_LIB) $(CRYPTO_LIB) | $(BIN)
	$(CXX) $(CXXFLAGS) -I$(VO) -o $@ test/rns-loopback.cpp src/rns_host.cpp src/UDPInterface.cpp $(RNS_LIB) $(CRYPTO_LIB)

RRCP_SMOKE := $(BIN)/rrcp-smoke
$(RRCP_SMOKE): test/rrcp-smoke.cpp $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB) | $(BIN)
	$(CXX) $(CXXFLAGS) -I$(RRCP)/src -I$(DACAR)/src -o $@ test/rrcp-smoke.cpp $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB)

RRCP_SYNC_NATIVE := $(BIN)/rrcp-sync-native
$(RRCP_SYNC_NATIVE): test/rrcp-sync-native.cpp $(MF_OBJS) $(BUILD)/fs_port_posix.o $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB) | $(BIN)
	$(CXX) $(CXXFLAGS) -o $@ test/rrcp-sync-native.cpp $(MF_OBJS) $(BUILD)/fs_port_posix.o $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB)

RRCP_NATIVE := $(BIN)/rrcp-native
$(RRCP_NATIVE): test/rrcp-native.cpp $(MF_OBJS) $(BUILD)/fs_port_posix.o $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB) | $(BIN)
	$(CXX) $(CXXFLAGS) -o $@ test/rrcp-native.cpp $(MF_OBJS) $(BUILD)/fs_port_posix.o $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB)

RRCP_PROVISION_NATIVE := $(BIN)/rrcp-provision-native
$(RRCP_PROVISION_NATIVE): test/rrcp-provision-native.cpp $(FT_O) $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB) | $(BIN)
	$(CXX) $(CXXFLAGS) -Isrc -o $@ test/rrcp-provision-native.cpp $(FT_O) $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB) -lc++ -lz

RRCP_MINT := $(BIN)/rrcp-mint
$(RRCP_MINT): src/rrcp_mint.cpp src/factotum.h $(FT_O) $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB) | $(BIN)
	$(CXX) $(CXXFLAGS) -Isrc -o $@ src/rrcp_mint.cpp $(FT_O) $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB) -lc++ -lz

FACTOTUM_NATIVE := $(BIN)/factotum-native
$(FACTOTUM_NATIVE): test/factotum-native.cpp $(FT_O) $(RNS_LIB) $(CRYPTO_LIB) $(DACAR_LIB) | $(BIN)
	$(CXX) $(CXXFLAGS) -Isrc -o $@ test/factotum-native.cpp $(FT_O) $(RNS_LIB) $(CRYPTO_LIB) $(DACAR_LIB) -lc++ -lz

CLOCK_NATIVE := $(BIN)/clock-native
$(CLOCK_NATIVE): test/clock-native.cpp $(MF_OBJS) $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB) | $(BIN)
	$(CXX) $(CXXFLAGS) -o $@ test/clock-native.cpp $(MF_OBJS) $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB)

FRAME_NATIVE := $(BIN)/frame-native
$(FRAME_NATIVE): test/frame-native.cpp src/frame_state.c src/frame_state.h | $(BIN)
	$(CXX) $(CXXFLAGS) -x c++ -o $@ test/frame-native.cpp src/frame_state.c

CONTEXT_NATIVE := $(BIN)/context-native
$(CONTEXT_NATIVE): test/context-native.cpp $(BUILD)/context.o $(BUILD)/factotum.o | $(BIN)
	$(CXX) $(CXXFLAGS) -o $@ test/context-native.cpp $(BUILD)/context.o $(BUILD)/factotum.o $(RNS_LIB) $(CRYPTO_LIB) $(DACAR_LIB)

NOTIFY_NATIVE := $(BIN)/notify-native
$(NOTIFY_NATIVE): test/notify-native.cpp $(BUILD)/notify.o | $(BIN)
	$(CXX) $(CXXFLAGS) -x c++ -x none -o $@ test/notify-native.cpp $(BUILD)/notify.o

MOUSE_MAP_NATIVE := $(BIN)/mouse-map-native
$(MOUSE_MAP_NATIVE): test/mouse-map-native.cpp src/mouse_map.c src/mouse_map.h | $(BIN)
	$(CXX) $(CXXFLAGS) -x c++ -o $@ test/mouse-map-native.cpp src/mouse_map.c

DEEPLINK_NATIVE := $(BIN)/deeplink-native
SD22_NATIVE := $(BIN)/sd22-native
SD33_NATIVE := $(BIN)/sd33-native
$(SD22_NATIVE): test/sd22-native.cpp $(BUILD)/notify.o src/sys_tree.c src/sys_tree.h | $(BIN)
	$(CXX) $(CXXFLAGS) -x c++ -x none -Isrc -o $@ test/sd22-native.cpp $(BUILD)/notify.o src/sys_tree.c
$(SD33_NATIVE): test/sd33-native.cpp src/policy.c src/policy.h | $(BIN)
	$(CXX) $(CXXFLAGS) -x c++ -x none -Isrc -o $@ test/sd33-native.cpp src/policy.c
CLIPBOARD_NATIVE := $(BIN)/clipboard-native
$(CLIPBOARD_NATIVE): test/clipboard-native.cpp src/clipboard.c src/clipboard.h | $(BIN)
	$(CXX) $(CXXFLAGS) -x c++ -x none -Isrc -o $@ test/clipboard-native.cpp src/clipboard.c
$(DEEPLINK_NATIVE): test/deeplink-native.cpp src/deeplink.c src/deeplink.h | $(BIN)
	$(CXX) $(CXXFLAGS) -x c++ -o $@ test/deeplink-native.cpp src/deeplink.c

MAILBOX_NATIVE := $(BIN)/mailbox-native
$(MAILBOX_NATIVE): test/mailbox-native.cpp $(MF_OBJS) $(BUILD)/fs_port_posix.o $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB) | $(BIN)
	$(CXX) $(CXXFLAGS) -o $@ test/mailbox-native.cpp $(MF_OBJS) $(BUILD)/fs_port_posix.o $(RRCP_LIB) $(DACAR_LIB) $(RNS_LIB) $(CRYPTO_LIB)

cross: $(FBPSPEC) $(FBPSPEC_VOLVELLE) $(STORAGE_NATIVE) $(CLOCK_NATIVE) $(FRAME_NATIVE) $(CONTEXT_NATIVE) $(NOTIFY_NATIVE) $(MOUSE_MAP_NATIVE) $(DEEPLINK_NATIVE) $(SD22_NATIVE) $(SD33_NATIVE) $(CLIPBOARD_NATIVE) $(MAILBOX_NATIVE) $(RNS_LOOPBACK) $(RRCP_SMOKE) $(RRCP_NATIVE) $(RRCP_SYNC_NATIVE) $(RRCP_PROVISION_NATIVE) mesh
	$(FBPSPEC) ../../platform/web/noflo/spec
	$(FBPSPEC_VOLVELLE) ../../components/suites
	rm -rf $(BUILD)/t/kvroot $(BUILD)/t/mbroot && mkdir -p $(BUILD)/t/kvroot $(BUILD)/t/mbroot
	$(STORAGE_NATIVE) $(BUILD)/t/kvroot
	$(CLOCK_NATIVE)
	$(MAILBOX_NATIVE) $(BUILD)/t/mbroot
	rm -rf $(BUILD)/t/frameroot && mkdir -p $(BUILD)/t/frameroot
	$(FRAME_NATIVE) $(BUILD)/t/frameroot
	rm -rf $(BUILD)/t/contextroot && mkdir -p $(BUILD)/t/contextroot
	$(CONTEXT_NATIVE) $(BUILD)/t/contextroot
	rm -rf $(BUILD)/t/notifyroot && mkdir -p $(BUILD)/t/notifyroot
	$(NOTIFY_NATIVE) $(BUILD)/t/notifyroot
	$(MOUSE_MAP_NATIVE)
	$(DEEPLINK_NATIVE)
	rm -rf $(BUILD)/t/sd22root && mkdir -p $(BUILD)/t/sd22root
	$(SD22_NATIVE)
	$(SD33_NATIVE)
	rm -rf $(BUILD)/t/heard && mkdir -p $(BUILD)/t/heard
	( cd $(BUILD)/t/heard && (VOLVELLE_RNS_ROOT=$(CURDIR)/$(BUILD)/t/heard/state $(CURDIR)/$(RNS_LOOPBACK) recv >/dev/null 2>&1 & p=$$!; sleep 1; $(CURDIR)/$(RNS_LOOPBACK) send 2>/dev/null; wait $$p ); \
	  [ -f state/rns/heard.tsv ] && grep -q "volvelle-test-node" state/rns/heard.tsv && echo "announce intake: heard row landed" )
	$(RRCP_SMOKE)
	rm -rf $(BUILD)/t/rrcproot && mkdir -p $(BUILD)/t/rrcproot
	$(RRCP_NATIVE) $(BUILD)/t/rrcproot
	rm -rf $(BUILD)/t/rrcpsync && mkdir -p $(BUILD)/t/rrcpsync
	$(RRCP_SYNC_NATIVE) $(BUILD)/t/rrcpsync
	rm -rf $(BUILD)/t/rrcpprov $(BUILD)/t/rrcpprov-other && mkdir -p $(BUILD)/t/rrcpprov
	$(RRCP_PROVISION_NATIVE) $(BUILD)/t/rrcpprov

# the mesh-real test (test/mesh-sync.sh): two full hosts syncing notes/
# over real RNS/RRCP with a Factotum-provisioned peer. Runs serially
# after the loopback spool test — the timing-sensitive suites stay
# serialized (see the node-suite note above).
mesh: $(HOST) $(RRCP_MINT) $(BUILD)/launcher.rom
	sh test/mesh-sync.sh

check: test
	node test/bundle.test.mjs
	node test/core.test.mjs
	if [ -n "$(HOST)" ]; then node test/host.test.mjs; fi
	node test/cli.test.mjs
	$(MAKE) cross

# bridge tests open real windows in the GUI session and touch the
# general pasteboard (saved/restored); run deliberately, not in CI
# distributable .dmg of the bundle; SIGN_IDENTITY/NOTARY_PROFILE hook
# into codesign/notarytool when a Developer ID is configured, otherwise
# the bundle ships ad-hoc signed for local installs
dmg: app
	if [ -n "$(SIGN_IDENTITY)" ]; then codesign --force --deep --options runtime --sign "$(SIGN_IDENTITY)" $(APP); fi
	hdiutil create -volname Volvelle -srcfolder $(APP) -ov -format UDZO $(BUILD)/Volvelle.dmg
	@echo "built $(BUILD)/Volvelle.dmg"

# install the bundle into the user's ~/Applications (no sudo): the
# trampoline resolution (trampoline.c) and the volvelle:// URL handler
# both look for ~/Applications/Volvelle.app or /Applications/Volvelle.app,
# and the ROM shims exec the bundle's volvelle-cli. Home install wins
# unless an /Applications copy exists. Idempotent: re-copies over the
# old bundle (Launch Services keys on the version stamp inside).
INSTALL_HOME ?= $(HOME)/Applications

install: app
	rm -rf $(INSTALL_HOME)/Volvelle.app
	cp -R $(APP) $(INSTALL_HOME)/Volvelle.app
	-/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f $(INSTALL_HOME)/Volvelle.app
	@echo "installed $(INSTALL_HOME)/Volvelle.app"

bridge: app
	node test/bridge.test.mjs

clean:
	rm -rf $(BUILD)
