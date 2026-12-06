# SPDX-License-Identifier: EUPL-1.2
# apps/apps.rec registry parser (Volvelle recfile, docs/file_formats.md §4.2).
#
# Usage: awk -v what=<ids|inrepo|chrome|ext|extsrc|all|tsv> [-v plat=<host>] \
#            -f registry.awk apps/apps.rec
#
# Prints space-separated slugs from the registry, in record order:
#   inrepo  in-repo apps (Source: apps/...) shipping on the -v plat host,
#           excluding system chrome
#   chrome  system-chrome ROMs (System: yes) shipping on the -v plat host
#   ext     external-repository apps (Source: sibling:...) on the -v plat host
#   extsrc  the same, as id=sibling:<repo>/<rom-path> pairs for build sync
#   all     every record shipping on the -v plat host, in registry order
#   ids     every record, in registry order, regardless of Platforms
#   tsv     one TSV line per record: id, system, platforms, graph (yes when
#           apps/<id>/graphs/host.json exists). No plat filter; callers do
#           their own filtering (file_formats.md §4.3).
# Field order inside a record is Id, Source, System, Platforms; see the
# registry file header.

/^Id: /		{ id = $2; src = ""; sys = ""; extpath = "" }
/^Source: /	{ src = $2; if (src ~ /^sibling:/) extpath = substr(src, 9) }
/^System: /	{ sys = $2 }
/^Platforms: /	{
	if (plat != "") {
		plats = $2
		for (i = 3; i <= NF; i++) plats = plats " " $i
		n = split(plats, p, " ")
		ship = 0
		for (i = 1; i <= n; i++) if (p[i] == plat) ship = 1
		if (!ship) next
	}
	if (what == "tsv") {
		plats = $2
		for (i = 3; i <= NF; i++) plats = plats " " $i
		graph = system("test -f apps/" id "/graphs/host.json") == 0 ? "yes" : ""
		printf "%s\t%s\t%s\t%s\n", id, (sys == "yes" ? "yes" : ""), plats, graph
		next
	}
	if (sys == "yes") chrome = chrome " " id
	else if (src ~ /^apps\//) inrepo = inrepo " " id
	else {
		ext = ext " " id
		extsrc = extsrc " " id "=sibling:" extpath
	}
	all = all " " id
	ids = ids " " id
}
END {
	out = inrepo
	if (what == "chrome") out = chrome
	else if (what == "ext") out = ext
	else if (what == "extsrc") out = extsrc
	else if (what == "all") out = all
	else if (what == "ids") out = ids
	sub(/^ /, "", out)
	print out
}
