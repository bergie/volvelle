# Volvelle platform root — the shared ROM build step (work doc #5).
#
# Assembles every in-repo app in the registry (apps/apps.rec) once into
# build/roms/<id>/<id>.rom, independent of any platform, and resolves
# external-repository ROMs (Source: sibling:<repo>/<rom-path>) from their
# committed build output. Platform Makefiles consume these artifacts
# instead of assembling their own copies: the web platform serves them,
# the macOS bundle copies them, and future platforms (T-Deck, Android,
# Flatpak) will embed them. Everything else about an app — name, icon,
# menus, degrees — is read from the assembled ROM's metadata block.
#
# POSIX make + cc only (docs/file_formats.md §6.3). uxnasm.c carries
# strict-aliasing UB that -O2 exposes, hence the flag.

CC ?= cc
CFLAGS ?= -O2 -Wall -Wextra

UXNASM := build/bin/uxnasm
REGISTRY := apps/apps.rec
REG_AWK := scripts/registry.awk

# every in-repo app, regardless of platform (platforms filter what they
# ship); smoke is a test-only fixture, not in the registry. System chrome
# ROMs are assembled too — chrome only changes how hosts *consume* a ROM,
# not where its bytes come from.
ROM_IDS := smoke $(shell awk -v what=inrepo -f $(REG_AWK) $(REGISTRY)) $(shell awk -v what=chrome -f $(REG_AWK) $(REGISTRY))
ROMS := $(foreach id,$(ROM_IDS),build/roms/$(id)/$(id).rom)

# external-repository ROMs: id=path pairs from the registry, resolved
# against APP_ROOT (the directory above this repository)
APP_ROOT ?= ..
SIB_SOURCES := $(subst sibling:,$(APP_ROOT)/,$(shell awk -v what=extsrc -f $(REG_AWK) $(REGISTRY)))

# resolved per-platform manifest: one TSV row per registry record
# (id, system, platforms, graph) — build/roms/manifest.tsv
MANIFEST := build/roms/manifest.tsv

.PHONY: all roms sync clean

all: sync roms $(MANIFEST)

roms: $(UXNASM) $(ROMS)

# copy sibling-repository ROMs into the shared build tree so platforms
# never talk to the checkouts directly
sync:
	@mkdir -p build/roms
	@for entry in $(SIB_SOURCES); do \
		id=$${entry%%=*}; src=$${entry#*=}; \
		if [ -f "$${src}" ]; then \
			mkdir -p build/roms/$$id; \
			cp "$$src" build/roms/$$id/$$id.rom; \
			echo "synced $$id from $$src"; \
		else \
			echo "warning: $$src not found (is the $$id repo checked out?)"; \
		fi; \
	done

$(MANIFEST): FORCE
	@mkdir -p build/roms
	@printf 'id\tsystem\tplatforms\tgraph\n' > $@
	@awk -v what=tsv -f $(REG_AWK) $(REGISTRY) >> $@

.PHONY: FORCE
FORCE:

$(UXNASM): vendor/uxnasm/uxnasm.c
	@mkdir -p build/bin
	$(CC) $(CFLAGS) -fno-strict-aliasing -o $@ $<

# per-app assembly rules; assembly runs with the app directory as cwd so
# ~includes resolve the same way under every assembler and lint harness
define ROM_RULE
build/roms/$(1)/$(1).rom: $(2) $(UXNASM)
	@mkdir -p build/roms/$(1)
	cd apps/$(1) && $(CURDIR)/$(UXNASM) $(1).tal $(CURDIR)/build/roms/$(1)/$(1).rom
endef

$(eval $(call ROM_RULE,smoke,$(wildcard apps/smoke/*.tal)))
$(eval $(call ROM_RULE,launcher,$(wildcard apps/launcher/launcher.tal) $(wildcard apps/launcher/lib/*.tal) $(wildcard lib/ui/*.tal) fonts/volvelle-fonts.tal))
$(eval $(call ROM_RULE,ui-gallery,$(wildcard apps/ui-gallery/*.tal) $(wildcard lib/ui/*.tal) lib/manifest.tal lib/menubar.tal fonts/volvelle-fonts.tal))
$(eval $(call ROM_RULE,status,apps/status/status.tal fonts/atkinson-mono-8x16.tal))
$(eval $(call ROM_RULE,notes,$(wildcard apps/notes/notes.tal) $(wildcard apps/notes/*.tal) $(wildcard apps/notes/lib/*.tal) $(wildcard lib/ui/*.tal) lib/theme.tal lib/manifest.tal lib/menubar.tal))

clean:
	rm -rf build
