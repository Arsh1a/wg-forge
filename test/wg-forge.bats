#!/usr/bin/env bats
#
# Unit tests for the pure helper functions in the wg-forge CLI.
#
# The script is sourced (not executed) so its functions are available without
# running a command or loading /etc/wg-forge/config.conf — this works because
# the dispatch block at the bottom of wg-forge is guarded by a
# "${BASH_SOURCE[0]}" == "${0}" check.
#
# Run with:  bats test/

setup() {
  source "${BATS_TEST_DIRNAME}/../wg-forge"
}

# ── bytes_to_human ──────────────────────────────────────────────

@test "bytes_to_human: zero and small byte counts" {
  [ "$(bytes_to_human 0)" = "0B" ]
  [ "$(bytes_to_human 512)" = "512B" ]
}

@test "bytes_to_human: defaults to 0B with no argument" {
  [ "$(bytes_to_human)" = "0B" ]
}

@test "bytes_to_human: KB / MB / GB boundaries" {
  [ "$(bytes_to_human 1024)" = "1.00KB" ]
  [ "$(bytes_to_human 1048576)" = "1.00MB" ]
  [ "$(bytes_to_human 1073741824)" = "1.00GB" ]
}

@test "bytes_to_human: fractional GB" {
  [ "$(bytes_to_human 1610612736)" = "1.50GB" ]
}

# ── human_to_bytes ──────────────────────────────────────────────

@test "human_to_bytes: GB / MB / KB units" {
  [ "$(human_to_bytes 10GB)" = "10737418240" ]
  [ "$(human_to_bytes 500MB)" = "524288000" ]
  [ "$(human_to_bytes 1KB)" = "1024" ]
}

@test "human_to_bytes: fractional value" {
  [ "$(human_to_bytes 1.5GB)" = "1610612736" ]
}

@test "human_to_bytes: case-insensitive units" {
  [ "$(human_to_bytes 10gb)" = "10737418240" ]
}

@test "human_to_bytes: bare number treated as bytes" {
  [ "$(human_to_bytes 2048)" = "2048" ]
  [ "$(human_to_bytes 512B)" = "512" ]
}

@test "human_to_bytes: short, binary, and terabyte units" {
  [ "$(human_to_bytes 10G)" = "10737418240" ]
  [ "$(human_to_bytes 10GiB)" = "10737418240" ]
  [ "$(human_to_bytes 1TB)" = "1099511627776" ]
  [ "$(human_to_bytes '5 MB')" = "5242880" ]
}

@test "human_to_bytes: rejects unknown units and empty input" {
  ! human_to_bytes 10X
  ! human_to_bytes 10GBs
  ! human_to_bytes 1h
  ! human_to_bytes abc
  ! human_to_bytes ""
}

# ── human_to_bytes ↔ bytes_to_human round-trip ──────────────────

@test "round-trip: 10GB -> bytes -> 10.00GB" {
  local b
  b=$(human_to_bytes 10GB)
  [ "$(bytes_to_human "$b")" = "10.00GB" ]
}

# ── handshake_age (date stubbed for determinism) ────────────────

@test "handshake_age: 0 means never" {
  [ "$(handshake_age 0)" = "never" ]
}

@test "handshake_age: seconds, minutes, hours buckets" {
  date() { echo 1000000; }   # freeze "now"
  [ "$(handshake_age 999970)" = "30s ago" ]   # 30 seconds
  [ "$(handshake_age 999400)" = "10m ago" ]   # 600 seconds
  [ "$(handshake_age 996400)" = "1h ago" ]    # 3600 seconds
}

# ── duration_to_seconds ─────────────────────────────────────────

@test "duration_to_seconds: weeks / days / hours / minutes" {
  [ "$(duration_to_seconds 2w)" = "1209600" ]   # 2 * 604800
  [ "$(duration_to_seconds 30d)" = "2592000" ]   # 30 * 86400
  [ "$(duration_to_seconds 12h)" = "43200" ]     # 12 * 3600
  [ "$(duration_to_seconds 90m)" = "5400" ]      # 90 * 60
}

@test "duration_to_seconds: case-insensitive units" {
  [ "$(duration_to_seconds 30D)" = "2592000" ]
}

@test "duration_to_seconds: bare number treated as seconds" {
  [ "$(duration_to_seconds 3600)" = "3600" ]
}

@test "duration_to_seconds: explicit seconds and leading zeros" {
  [ "$(duration_to_seconds 45s)" = "45" ]
  [ "$(duration_to_seconds 08m)" = "480" ]
}

@test "duration_to_seconds: rejects unknown units and empty input" {
  ! duration_to_seconds ''
  ! duration_to_seconds never
  ! duration_to_seconds 30days
  ! duration_to_seconds 1h30m
  ! duration_to_seconds 10GB
}

# ── expiry_remaining (date stubbed for determinism) ─────────────

@test "expiry_remaining: 0 / empty means never" {
  [ "$(expiry_remaining 0)" = "never" ]
  [ "$(expiry_remaining '')" = "never" ]
}

@test "expiry_remaining: past timestamp is expired" {
  date() { echo 1000000; }   # freeze "now"
  [ "$(expiry_remaining 999999)" = "expired" ]   # 1s in the past
  [ "$(expiry_remaining 1000000)" = "expired" ]  # exactly now
}

@test "expiry_remaining: minutes / hours / days buckets" {
  date() { echo 1000000; }   # freeze "now"
  [ "$(expiry_remaining 1000600)" = "10m left" ]    # +600s
  [ "$(expiry_remaining 1003600)" = "1h left" ]     # +3600s
  [ "$(expiry_remaining 1086400)" = "1d left" ]     # +86400s
}

# ── next_ip ─────────────────────────────────────────────────────

@test "next_ip: first client when registry is empty" {
  WG_SUBNET="10.99.0"
  CLIENTS_FILE="$BATS_TEST_TMPDIR/clients.conf"
  printf '# wg-forge data\n' > "$CLIENTS_FILE"
  [ "$(next_ip)" = "10.99.0.3" ]
}

@test "next_ip: increments past the highest octet (numeric, not lexical sort)" {
  WG_SUBNET="10.99.0"
  CLIENTS_FILE="$BATS_TEST_TMPDIR/clients.conf"
  cat > "$CLIENTS_FILE" <<'EOF'
# wg-forge data
alice:PUBA:10.99.0.3/32
bob:PUBB:10.99.0.10/32
carol:PUBC:10.99.0.4/32
EOF
  # Highest is .10 (numeric), so next must be .11 — a lexical sort would
  # wrongly pick .4 and return .5.
  [ "$(next_ip)" = "10.99.0.11" ]
}

@test "next_ip: fails once the subnet is exhausted" {
  WG_SUBNET="10.99.0"
  CLIENTS_FILE="$BATS_TEST_TMPDIR/clients.conf"
  cat > "$CLIENTS_FILE" <<'EOF'
# wg-forge data
alice:PUBA:10.99.0.254/32
EOF
  run next_ip
  [ "$status" -ne 0 ]
}

# ── file_line / file_has / file_drop ────────────────────────────

seed_clients() {
  CLIENTS_FILE="$BATS_TEST_TMPDIR/clients.conf"
  cat > "$CLIENTS_FILE" <<'EOF'
# wg-forge data
a.b-12345:PUBA:10.99.0.3/32
axb-12345:PUBB:10.99.0.4/32
EOF
}

@test "file_line: a dot in the name matches only itself" {
  seed_clients
  [ "$(file_line "$CLIENTS_FILE" "a.b-12345")" = "a.b-12345:PUBA:10.99.0.3/32" ]
  [ -z "$(file_line "$CLIENTS_FILE" ".....-12345")" ]
}

@test "file_has: exact match only" {
  seed_clients
  file_has "$CLIENTS_FILE" "axb-12345"
  ! file_has "$CLIENTS_FILE" "a.b"
  ! file_has "$CLIENTS_FILE" "..b-12345"
}

@test "file_drop: removes only the named client" {
  seed_clients
  file_drop "$CLIENTS_FILE" "a.b-12345"
  ! grep -q 'PUBA' "$CLIENTS_FILE"
  grep -q 'PUBB' "$CLIENTS_FILE"
  grep -q '^# wg-forge data$' "$CLIENTS_FILE"
}

@test "file_set_field: rewrites a key that contains slashes" {
  seed_clients
  file_set_field "$CLIENTS_FILE" "axb-12345" 2 "NEW/k+y="
  grep -q '^axb-12345:NEW/k+y=:10.99.0.4/32$' "$CLIENTS_FILE"
  grep -q '^a.b-12345:PUBA:' "$CLIENTS_FILE"
}

@test "valid_name: allows letters, digits, dot, dash, underscore" {
  valid_name "john.doe_1-x"
  ! valid_name "a/b"
  ! valid_name "a b"
  ! valid_name ""
}

# ── usage accounting (wg_peer_info stubbed) ─────────────────────

seed_usage() {
  LIMITS_FILE="$BATS_TEST_TMPDIR/limits.conf"
  TOTAL_FILE="$BATS_TEST_TMPDIR/total.conf"
  printf '# wg-forge data\n%s\n' "$1" > "$LIMITS_FILE"
  printf '# wg-forge data\nalice:1000\n' > "$TOTAL_FILE"
  wg_peer_info() {
    [ -n "$PEER_RX" ] || return 0
    printf 'PUB\t(none)\t1.2.3.4:5\t10.99.0.3/32\t0\t%s\t%s\t25\n' "$PEER_RX" "$PEER_TX"
  }
}

@test "usage_delta: counts from zero after a counter reset" {
  [ "$(usage_delta 500 600)" = "100" ]
  [ "$(usage_delta 500 30)" = "30" ]
}

@test "account_usage: adds the growth since the last check" {
  seed_usage "alice:0:500:active:0:500"
  PEER_RX=400 PEER_TX=200 account_usage alice PUB
  grep -q '^alice:0:600:active:0:600$' "$LIMITS_FILE"
  grep -q '^alice:1100$' "$TOTAL_FILE"
}

@test "account_usage: keeps usage and lifetime when the counter resets" {
  seed_usage "alice:0:500:active:0:500"
  PEER_RX=20 PEER_TX=10 account_usage alice PUB
  grep -q '^alice:0:530:active:0:30$' "$LIMITS_FILE"
  grep -q '^alice:1030$' "$TOTAL_FILE"
}

@test "account_usage: migrates a legacy line without a last counter" {
  seed_usage "alice:100:40:active"
  PEER_RX=30 PEER_TX=20 account_usage alice PUB
  grep -q '^alice:100:50:active::50$' "$LIMITS_FILE"
  grep -q '^alice:1010$' "$TOTAL_FILE"
}

@test "account_usage: no change when the peer is not loaded" {
  seed_usage "alice:0:500:active:0:500"
  PEER_RX="" account_usage alice PUB
  grep -q '^alice:0:500:active:0:500$' "$LIMITS_FILE"
  grep -q '^alice:1000$' "$TOTAL_FILE"
}

@test "current_usage: stored usage plus unrecorded growth" {
  [ "$(current_usage "alice:0:500:active:0:500" 650)" = "650" ]
  [ "$(current_usage "alice:0:500:active:0:500" 20)" = "520" ]
  [ "$(current_usage "alice:0:500:active:0:500" "")" = "500" ]
}

# ── peer_conf_write / peer_conf_remove ──────────────────────────

# Writes a two-peer wg0.conf into WG_CONF for the tests below.
seed_wg_conf() {
  WG_CONF="$BATS_TEST_TMPDIR/wg0.conf"
  cat > "$WG_CONF" <<'EOF'
[Interface]
Address = 10.99.0.1/24
ListenPort = 51820
PrivateKey = SERVERKEY
EOF
  peer_conf_write "alice-a1b2c" "PUBA/x+y=" "10.99.0.3"
  peer_conf_write "bob-d4e5f"   "PUBB/z+w=" "10.99.0.4"
}

@test "peer_conf_write: appends a peer block per client" {
  seed_wg_conf
  [ "$(grep -c '^\[Peer\]' "$WG_CONF")" = "2" ]
  grep -q '^# alice-a1b2c$'                "$WG_CONF"
  grep -q '^AllowedIPs = 10.99.0.3/32$'    "$WG_CONF"
}

@test "peer_conf_write: rewrites in place rather than duplicating" {
  seed_wg_conf
  peer_conf_write "alice-a1b2c" "NEWPUB/a+b=" "10.99.0.3"
  [ "$(grep -c '^\[Peer\]' "$WG_CONF")" = "2" ]
  [ "$(grep -c 'alice-a1b2c' "$WG_CONF")" = "1" ]
  grep -q 'PublicKey = NEWPUB/a+b=' "$WG_CONF"
  ! grep -q 'PUBA/x+y=' "$WG_CONF"
}

@test "peer_conf_write: the disabled form comments out every line of the block" {
  seed_wg_conf
  peer_conf_write "alice-a1b2c" "PUBA/x+y=" "10.99.0.3" "#"
  grep -q '^#\[Peer\]$'                     "$WG_CONF"
  grep -q '^#PublicKey = PUBA/x+y=$'        "$WG_CONF"
  grep -q '^#AllowedIPs = 10.99.0.3/32$'    "$WG_CONF"
}

@test "peer_conf_write: disabling leaves no key line outside a live [Peer]" {
  seed_wg_conf
  peer_conf_write "alice-a1b2c" "PUBA/x+y=" "10.99.0.3" "#"
  # A half-commented block would leave PublicKey/AllowedIPs attached to the
  # preceding section, which breaks wg-quick on the next reboot.
  run awk '/^\[/{sec=$0}
           /^(PublicKey|AllowedIPs)/{ if (sec != "[Peer]") { bad=1 } }
           END{exit bad}' "$WG_CONF"
  [ "$status" -eq 0 ]
}

@test "peer_conf_write: disabling one client leaves the others active" {
  seed_wg_conf
  peer_conf_write "alice-a1b2c" "PUBA/x+y=" "10.99.0.3" "#"
  [ "$(grep -c '^\[Peer\]' "$WG_CONF")" = "1" ]
  grep -q '^PublicKey = PUBB/z+w=$' "$WG_CONF"
}

@test "peer_conf_write: re-enabling restores an active block" {
  seed_wg_conf
  peer_conf_write "alice-a1b2c" "PUBA/x+y=" "10.99.0.3" "#"
  peer_conf_write "alice-a1b2c" "PUBA/x+y=" "10.99.0.3"
  [ "$(grep -c '^\[Peer\]' "$WG_CONF")" = "2" ]
  grep -q '^PublicKey = PUBA/x+y=$' "$WG_CONF"
  ! grep -q '^#PublicKey' "$WG_CONF"
}

@test "peer_conf_remove: drops an active block and keeps the rest" {
  seed_wg_conf
  peer_conf_remove "alice-a1b2c"
  ! grep -q 'alice-a1b2c' "$WG_CONF"
  grep -q 'PUBB/z+w=' "$WG_CONF"
  [ "$(grep -c '^\[Peer\]' "$WG_CONF")" = "1" ]
}

@test "peer_conf_remove: drops a disabled block" {
  seed_wg_conf
  peer_conf_write "alice-a1b2c" "PUBA/x+y=" "10.99.0.3" "#"
  peer_conf_remove "alice-a1b2c"
  ! grep -q 'PUBA/x+y=' "$WG_CONF"
  grep -q 'PUBB/z+w=' "$WG_CONF"
}

@test "peer_conf_remove: drops the legacy '# DISABLED' block" {
  seed_wg_conf
  cat >> "$WG_CONF" <<'EOF'

# DISABLED
# [Peer]
# carol-x9y8z
PublicKey = PUBC/q+r=
AllowedIPs = 10.99.0.5/32
EOF
  peer_conf_remove "carol-x9y8z"
  ! grep -q 'PUBC/q+r=' "$WG_CONF"
  ! grep -q 'DISABLED'  "$WG_CONF"
  grep -q 'PUBB/z+w=' "$WG_CONF"
}

# ── client_config (DNS is configurable) ─────────────────────────

@test "client_config: uses WG_DNS when set" {
  WG_DNS="1.1.1.1"
  VPS_PUBKEY="SRVPUB"
  VPS_ENDPOINT="1.2.3.4:51820"
  run client_config "CLIENTPRIV" "10.99.0.3"
  [[ "$output" == *"DNS = 1.1.1.1"* ]]
}

@test "client_config: falls back to 8.8.8.8 when WG_DNS is unset" {
  unset WG_DNS
  VPS_PUBKEY="SRVPUB"
  VPS_ENDPOINT="1.2.3.4:51820"
  run client_config "CLIENTPRIV" "10.99.0.3"
  [[ "$output" == *"DNS = 8.8.8.8"* ]]
}

@test "client_config: accepts multiple comma-separated DNS servers" {
  WG_DNS="1.1.1.1, 1.0.0.1"
  VPS_PUBKEY="SRVPUB"
  VPS_ENDPOINT="1.2.3.4:51820"
  run client_config "CLIENTPRIV" "10.99.0.3"
  [[ "$output" == *"DNS = 1.1.1.1, 1.0.0.1"* ]]
}

@test "client_config: normalizes the address to a single /32" {
  WG_DNS="8.8.8.8"
  VPS_PUBKEY="SRVPUB"
  VPS_ENDPOINT="1.2.3.4:51820"
  # Whether the caller passes a bare IP or one already carrying /32,
  # the rendered config must contain exactly one /32 suffix.
  run client_config "CLIENTPRIV" "10.99.0.3/32"
  [[ "$output" == *"Address = 10.99.0.3/32"* ]]
  [[ "$output" != *"/32/32"* ]]
}

# ── client_config (AllowedIPs / split tunnel is configurable) ───

@test "client_config: defaults to full tunnel when WG_ALLOWED_IPS is unset" {
  unset WG_ALLOWED_IPS
  VPS_PUBKEY="SRVPUB"
  VPS_ENDPOINT="1.2.3.4:51820"
  run client_config "CLIENTPRIV" "10.99.0.3"
  [[ "$output" == *"AllowedIPs = 0.0.0.0/0"* ]]
}

@test "client_config: uses WG_ALLOWED_IPS for a split tunnel when set" {
  WG_ALLOWED_IPS="10.0.0.0/8"
  VPS_PUBKEY="SRVPUB"
  VPS_ENDPOINT="1.2.3.4:51820"
  run client_config "CLIENTPRIV" "10.99.0.3"
  [[ "$output" == *"AllowedIPs = 10.0.0.0/8"* ]]
  [[ "$output" != *"AllowedIPs = 0.0.0.0/0"* ]]
}

@test "client_config: accepts multiple comma-separated routes" {
  WG_ALLOWED_IPS="10.0.0.0/8, 192.168.1.0/24"
  VPS_PUBKEY="SRVPUB"
  VPS_ENDPOINT="1.2.3.4:51820"
  run client_config "CLIENTPRIV" "10.99.0.3"
  [[ "$output" == *"AllowedIPs = 10.0.0.0/8, 192.168.1.0/24"* ]]
}

# ── is_expired (date stubbed for determinism) ───────────────────

@test "is_expired: unset or zero never expires" {
  ! is_expired ""
  ! is_expired 0
}

@test "is_expired: past and present timestamps are expired" {
  date() { echo 1000000; }
  is_expired 999999
  is_expired 1000000
  ! is_expired 1000001
}

@test "next_ip: ignores clients from an earlier subnet" {
  WG_SUBNET="10.50.0"
  CLIENTS_FILE="$BATS_TEST_TMPDIR/clients.conf"
  cat > "$CLIENTS_FILE" <<'CONF'
# wg-forge data
old:PUBA:10.99.0.40/32
new:PUBB:10.50.0.5/32
CONF
  [ "$(next_ip)" = "10.50.0.6" ]
}

@test "next_ip: a similar subnet does not count" {
  WG_SUBNET="10.9.0"
  CLIENTS_FILE="$BATS_TEST_TMPDIR/clients.conf"
  printf '# wg-forge data\nold:PUBA:10.99.0.40/32\n' > "$CLIENTS_FILE"
  [ "$(next_ip)" = "10.9.0.3" ]
}
