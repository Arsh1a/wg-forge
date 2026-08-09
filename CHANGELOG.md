# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.4.8] - 2026-08-09

### Fixed

- The web dashboard could not start on a host that already had Node.js. Setup only installed Node when the `node` command was missing, but the service unit ran `/usr/local/bin/node` — the path Node is installed to — so on a host with a distro or nvm Node the dashboard failed to start with no useful error. The unit now resolves `node` from `PATH`.
- The bundled Node.js download was hardcoded to `linux-x64`, so opting into the web dashboard on an arm64 or armv7l host (Oracle Cloud, Ampere, Raspberry Pi) installed binaries that could not run. The architecture is now detected, and an unsupported one fails with a clear message instead of a broken install.
- A Node.js older than 20, or one installed without npm, is now replaced rather than used — the SvelteKit build previously failed partway through with an unrelated-looking error.
- The installer staged systemd units in `/tmp` before installing them, where a pre-planted symlink could redirect a root-owned write. Units are downloaded straight to `/etc/systemd/system`.
- `checklimits` took its lock on a file under `/run/lock`, which is world-writable on most systems, and skipped the run entirely when `flock` was unavailable — silently disabling limit and expiry enforcement. It now locks the limits file read-only and runs unlocked if `flock` is missing.
- Documented the `wg-forge-tracker` service in the uninstall steps; following them previously left the daemon running and its unit and binary installed. Added `openssl` and the Node.js version/architecture requirements.

## [0.4.7] - 2026-08-09

### Fixed

- Firewall ports are never opened outside the web dashboard flow. `wg-forge setup` opened no ports at all, so on a host running ufw or firewalld a fresh install came up with WireGuard listening but unreachable — handshakes just timed out. Setup now opens the WireGuard listen port (UDP) and allows forwarding on the VPN interface, and the nginx flow opens 80/443 before certbot runs, which previously made HTTPS issuance fail on a firewalled host. Both ufw and firewalld are handled; hosts with neither are unaffected. Choosing "no" at the web dashboard prompt no longer skips any of it.
- Disabling a client corrupted `wg0.conf`. Only the `[Peer]` line was commented out, leaving its `PublicKey` and `AllowedIPs` attached to whatever section came before — silently reassigning them to another peer, or to `[Interface]` for the first client, where it stops `wg-quick` from bringing the interface up at all after a reboot. The whole peer block is now commented as a unit, and blocks left broken by earlier versions are repaired on the next enable/disable/remove.
- Clients disabled for exceeding their bandwidth limit came back after a reboot. `checklimits` removed the running peer but never updated `wg0.conf`, unlike the expiry path.
- `wg-forge remove` left a stale peer block behind when the client was disabled, since it only matched the active form.
- `wg-forge regenerate` could corrupt `clients.conf` when the old public key contained a `/`, and silently re-enabled a disabled client.
- Concurrent writes to `limits.conf` and `total_bandwidth.conf` could interleave and lose data or leave the file half-written — the 30s `checklimits` timer and the web dashboard write the same files. Writes are now atomic, and overlapping `checklimits` runs are skipped rather than interleaved. This also removes the fixed `/tmp/.wgf_lim` and `/tmp/.wgf_tot` paths, which were writable by any local user while the CLI runs as root.
- `wg-forge help`, `version`, and `update` no longer fail with "Config not found" before the first `wg-forge setup`.
- `wg-forge setup` on an already-configured host now asks for confirmation first — it issues a new server key, which orphans every existing client.
- `wg-forge update` ran `rm -rf build` in whatever directory it happened to be in if the build directory was missing, and continued after a failed `npm install`.
- `next_ip` returned invalid addresses past `.254` instead of reporting the subnet as full.
- The web dashboard passed client names, actions, and amounts straight into a shell command string as root. An authenticated user could run arbitrary commands through the add/action/bulk forms; the config download endpoint interpolated the URL name into a filesystem path. Commands now execute without a shell, and names, actions, and amounts are validated.
- The dashboard login compared credentials with a non-constant-time `===`, and crashed with a 500 instead of failing the login when `web.conf` was unreadable. Expired sessions are now evicted rather than accumulating for the process lifetime.
- `openssl` is required for the web dashboard but was never installed or checked; without it the secret URL slug and password salt were silently empty.

## [0.4.6] - 2026-06-30

### Changed

- Redesigned the web dashboard. A refreshed dark theme built around WireGuard's crimson, with a server status bar showing live aggregate metrics (clients, active, session, and lifetime traffic), per-client usage progress bars, client search/filter, and monospaced technical columns (IP, usage, lifetime, expiry, last seen). Add Client, Extend, Set expiry, and Share are now modal dialogs and bulk selection uses a floating action bar, so opening a control no longer shifts the table. No behavioural or CLI changes — same actions, same data.

## [0.4.5] - 2026-06-30

### Added

- Time-based client expiry. Give a client an expiry when creating it (`wg-forge add john 10GB 30d`) or any time afterwards (`wg-forge setexpiry john 7d`); clear it with `wg-forge setexpiry john never`. Durations accept `w`/`d`/`h`/`m` units (e.g. `2w`, `30d`, `12h`, `90m`). Expired clients are automatically disabled on the existing `wg-forge-checklimits.timer` schedule — the peer is removed and commented out in `wg0.conf` so it stays revoked across reboots, even for clients that never connected. Re-enabling a client preserves its expiry (with a warning if it has already passed). Time remaining is shown in `wg-forge list`, `wg-forge show`, and the web dashboard, where clients can also be created with an expiry and have it changed via a per-client "Expiry" control. Stored as an optional 5th field in `limits.conf`; existing clients default to no expiry.

## [0.4.4] - 2026-06-30

### Added

- Split tunneling / custom `AllowedIPs`. `wg-forge setup` now prompts for the client routes (default `0.0.0.0/0`, a full tunnel), and a new `wg-forge setroutes <AllowedIPs>` command changes it afterwards — narrow it to specific subnets (e.g. `10.0.0.0/8`) so only that traffic goes through the VPN, or pass comma-separated routes (e.g. `10.0.0.0/8, 192.168.1.0/24`). The web dashboard's config download/QR uses the same setting. Configs created before this release fall back to `0.0.0.0/0`.

## [0.4.3] - 2026-06-30

### Added

- Configurable client DNS. `wg-forge setup` now prompts for the DNS server(s) pushed to clients (default `8.8.8.8`), and a new `wg-forge setdns <dns>` command changes it afterwards — point clients at a Pi-hole/AdGuard resolver, or pass comma-separated servers (e.g. `1.1.1.1, 1.0.0.1`). The web dashboard's config download/QR uses the same setting. Configs created before this release fall back to `8.8.8.8`.

## [0.4.2] - 2026-05-27

### Fixed

- Install `iptables-nft` on dnf/yum systems so `wg-quick` PostUp/PostDown iptables rules work out of the box (#3)

## [0.4.1] - 2026-04-29

### Added

- Bulk actions in the web dashboard

## [0.4.0] - 2026-04-29

### Fixed

- nginx and certbot now install correctly during HTTPS setup — `install_wg_deps` was hardcoded to WireGuard packages and ignored arguments; replaced with a generic `install_pkgs` helper
- `wg-forge update` no longer errors with `getcwd` — fixed by `cd /tmp` before removing the web directory
- Removed `setup-web` subcommand (was incomplete)

## [0.3.9] - 2026-04-29

### Fixed

- `wg-forge setup` now automatically opens the web port in ufw when the firewall is active

## [0.3.8] - 2026-04-29

### Fixed

- `wg-forge update` now replaces the CLI binary last to prevent bash from reading the new file mid-execution and throwing a syntax error

## [0.3.7] - 2026-04-28

### Fixed

- Double `/32` suffix bug in `enable`, `extend`, and `regenerate` commands causing WireGuard to reject peers

## [0.3.6] - 2026-04-28

### Fixed

- `wg-forge update` now does a fully clean install

## [0.3.5] - 2026-04-28

### Fixed

- Fixed text coloring issue on web dashboard

## [0.3.4] - 2026-04-28

### Fixed

- Copy button in share modal now works over plain HTTP using a `execCommand` fallback (clipboard API requires HTTPS)
- Default text color set to white globally to fix black text appearing in modal and other components

## [0.3.3] - 2026-04-28

### Fixed

- `wg-forge update` now updates in-place without requiring `wg-forge setup` again — updates the CLI binary, systemd units, web source, rebuilds the web dashboard, and restarts services, all while leaving WireGuard config and client data untouched

## [0.3.2] - 2026-04-28

### Added

- Key regeneration in the web dashboard

## [0.3.1] - 2026-04-27

### Added

- Config sharing in the web dashboard

## [0.3.0] - 2026-04-27

### Added

- Web dashboard at `web/`

## [0.2.3] - 2026-04-27

### Changed

- Bandwidth limit check interval reduced from 5 minutes to 30 seconds for faster enforcement

## [0.2.2] - 2026-04-27

### Added

- `wg-forge update [version]` — updates wg-forge in-place by re-running the installer; optionally pin to a specific version (e.g. `v0.2.1`)

## [0.2.1] - 2026-04-27

### Fixed

- Replaced unreliable cron job with a systemd timer (`wg-forge-checklimits.timer`) for bandwidth limit enforcement — ensures limits are checked every 5 minutes regardless of whether cron is installed

## [0.2.0] - 2026-04-27

### Changed

- `wg-forge setup` now fully initializes the WireGuard server from scratch:
  - Installs WireGuard if not present (apt/dnf/yum/pacman)
  - Auto-detects server public IP and default network interface
  - Generates server keypair and writes `/etc/wireguard/wg0.conf`
  - Enables IP forwarding via sysctl
  - Configures iptables NAT (PostUp/PostDown) so clients can route traffic through the server
  - Starts and enables `wg-quick@wg0` via systemd
- Users no longer need WireGuard setuped — `setup` handles everything

## [0.1.1] - 2026-04-27

### Fixed

- Installer now auto-installs missing dependencies on apt/dnf/yum/pacman systems instead of failing with an error

## [0.1.0] - 2026-04-27

### Added

- `wg-forge add` - create WireGuard clients with optional bandwidth limits
- `wg-forge remove` - remove a client and preserve bandwidth history
- `wg-forge show` - display client info, live session stats, and WireGuard config
- `wg-forge list` - table view of all clients with status, usage, and last seen
- `wg-forge disable` / `enable` - revoke and restore access; persisted in `wg0.conf` so state survives reboots
- `wg-forge extend` - add bandwidth to a client (re-enables if disabled)
- `wg-forge setlimit` - change a client's bandwidth cap
- `wg-forge regenerate` - issue a new keypair for a client
- `wg-forge checklimits` - enforce limits and update lifetime totals (designed for cron)
- `wg-forge total` - lifetime bandwidth usage per client
- `wg-forge setup` - interactive first-run configuration
- `wg-forge version` - print installed version
- `wg-forge-tracker` - background daemon accumulating interface-level bandwidth stats
- Systemd service (`wg-forge-tracker.service`) for the tracker daemon
- QR code output in `add` and `show` when `qrencode` is installed
- Client name validation - rejects names containing `:`, `/`, or special characters
- Installer (`install.sh`) downloads all files from GitHub; supports optional version pin (`sudo bash -s -- v1.0.0`)
