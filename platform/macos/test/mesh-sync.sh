#!/bin/sh
# Mesh-real notes sync (docs/utility.md §7.6): two full volvelle-host
# processes in separate data roots over UDP loopback, the owner device
# in Factotum keyring-backed mint mode, the peer provisioned out-of-band
# (rrcp-mint → sys/rrcp/provision) with namespace salt + read/write
# grants. A note written into the owner's notes/ share must appear in
# the peer's, and vice versa.
# SPDX-License-Identifier: EUPL-1.2
set -e
cd "$(dirname "$0")/.."
ABS=$(pwd)
BIN="$ABS/build/bin"
ROOT="$ABS/build/t/mesh"
A="$ROOT/a"
B="$ROOT/b"
PA=42690
PB=42691

rm -rf "$ROOT"
mkdir -p "$A/apps" "$B/apps"

run_host() { # <dir> <local-port> <peer-port>
	(cd "$1" && exec env VOLVELLE_NO_SHARED_INSTANCE=1 timeout 150 "$BIN/volvelle-host" --renderer dummy \
	    --rns-port "$2" --rns-peer-port "$3" --restarts -1 --status none \
	    --launcher "$ABS/build/launcher.rom" --apps apps --shell) > "$1/host.log" 2>&1 &
}

fail() {
	echo "mesh-sync: FAIL ($1)" >&2
	kill $PID_A $PID_B 2>/dev/null || true
	pkill -f "volvelle-host --renderer dummy --rns-port $PA" 2>/dev/null || true
	pkill -f "volvelle-host --renderer dummy --rns-port $PB" 2>/dev/null || true
	exit 1
}

# ---- phase 1: boot both hosts once so the identities are minted ----
run_host "$A" "$PA" "$PB"; PID_A=$!
run_host "$B" "$PB" "$PA"; PID_B=$!
sleep 4
kill $PID_A $PID_B 2>/dev/null || true
wait $PID_A 2>/dev/null || true
wait $PID_B 2>/dev/null || true
[ -f "$A/state/keyring/identity.key" ] || fail "owner identity not minted"
[ -f "$B/state/keyring/identity.key" ] || fail "peer identity not minted"

# ---- phase 2: provision the peer out-of-band ----
ADEST=$("$BIN/rrcp-mint" --dest "$A")
BDEST=$("$BIN/rrcp-mint" --dest "$B")
[ -n "$ADEST" ] && [ -n "$BDEST" ] || fail "transport destination hashes"
mkdir -p "$A/sys/rrcp" "$A/notes" "$B/sys/rrcp" "$B/notes"
# the owner stays self-anchored (keyring mint mode); it just learns its peer
printf 'peer=%s\n' "$BDEST" > "$A/sys/rrcp/provision"
# the peer gets the owner key, namespace salt, and grants
"$BIN/rrcp-mint" "$A" "$B" notes > "$B/sys/rrcp/provision"
printf 'peer=%s\n' "$ADEST" >> "$B/sys/rrcp/provision"
grep -q "^owner=" "$B/sys/rrcp/provision" || fail "provision file"
grep -q "^salt=" "$B/sys/rrcp/provision" || fail "provision salt"
grep -q "^write=" "$B/sys/rrcp/provision" || fail "provision write cap"

# ---- phase 3: two full hosts converge over real RNS/RRCP ----
run_host "$A" "$PA" "$PB"; PID_A=$!
run_host "$B" "$PB" "$PA"; PID_B=$!
sleep 3

# the owner pushes its note to the provisioned peer
printf 'hello-from-a\n' > "$A/notes/hello.txt"
i=0
while [ $i -lt 90 ]; do
	[ -f "$B/notes/hello.txt" ] && break
	i=$((i + 1))
	sleep 1
done
[ "$(cat "$B/notes/hello.txt" 2>/dev/null)" = "hello-from-a" ] \
    || fail "note did not reach the peer"

# and the provisioned peer pushes back (its write grant is honored)
printf 'hello-from-b\n' > "$B/notes/reply.txt"
i=0
while [ $i -lt 90 ]; do
	[ -f "$A/notes/reply.txt" ] && break
	i=$((i + 1))
	sleep 1
done
[ "$(cat "$A/notes/reply.txt" 2>/dev/null)" = "hello-from-b" ] \
    || fail "reply did not reach the owner"

kill $PID_A $PID_B 2>/dev/null || true
wait $PID_A 2>/dev/null || true
wait $PID_B 2>/dev/null || true
echo "mesh-sync: all green (two hosts, provisioned peer, bidirectional notes sync)"
