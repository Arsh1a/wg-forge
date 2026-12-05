# wg-forge

Self-hosted WireGuard server manager. Sets up a VPN server from scratch, manages clients with bandwidth limits, and includes a web dashboard.

## Install

```bash
curl -fsSL https://raw.githubusercontent.com/Arsh1a/wg-forge/main/install.sh | sudo bash
sudo wg-forge setup
```

`wg-forge setup` walks you through installing WireGuard, configuring the server, and optionally setting up the web dashboard.

## Web Dashboard

<p align="center"><img src="assets/dashboard.png" width="800" alt="wg-forge dashboard"></p>

The web dashboard lets you manage clients from a browser. It is set up as part of `wg-forge setup`.

- Add, remove, disable, and enable clients
- Extend bandwidth limits
- See usage against each limit, lifetime usage, and last-seen time
- Protected by a secret URL (only people with the link can reach the login page)

To see your dashboard URL and credentials at any time:

```bash
wg-forge web
```

## Commands

```
wg-forge setup                 Install WireGuard + configure server (run once)
wg-forge web                   Show web dashboard URL and status

wg-forge add <n> [limit] [expiry]  Create client  (e.g. add john 10GB 30d)
wg-forge remove <n>            Remove client
wg-forge show <n>              Show config + QR code
wg-forge list                  List all clients
wg-forge disable <n>           Revoke access
wg-forge enable <n>            Restore access + reset session
wg-forge extend <n> <amount>   Add bandwidth  (e.g. extend john 5GB)
wg-forge setlimit <n> <limit>  Change bandwidth limit
wg-forge setexpiry <n> <when>  Set/clear time expiry (e.g. 30d, or 'never')
wg-forge setdns <dns>          Set DNS pushed to clients (e.g. 1.1.1.1)
wg-forge setroutes <ips>       Set client routes / split tunnel (e.g. 0.0.0.0/0)
wg-forge regenerate <n>        Issue new keypair
wg-forge total                 Lifetime usage per user
wg-forge update [version]      Update to latest release
```

## Time-based expiry

Clients can be given an expiry time, after which their access is automatically revoked. Set it when creating a client or any time afterwards:

```bash
wg-forge add john 10GB 30d        # 10GB cap and expires in 30 days
wg-forge add guest 0 24h          # no bandwidth cap, expires in 24 hours
wg-forge setexpiry john 7d        # (re)set expiry to 7 days from now
wg-forge setexpiry john never     # clear the expiry
```

Durations are `w` (weeks), `d` (days), `h` (hours), `m` (minutes), or `s` (seconds) — e.g. `2w`, `30d`, `12h`, `90m`. A bare number is seconds.

Sizes for limits and `extend` use `KB`, `MB`, `GB`, or `TB` (also `K`, `M`, `G`, `T`, or `GiB` style), all powers of 1024 — e.g. `500MB`, `10G`, `1.5TB`. A bare number is bytes. Anything else is rejected.

Enforcement runs on the same schedule as the bandwidth check (`wg-forge-checklimits.timer`): once a client is past its expiry it is disabled (peer removed and commented out in `wg0.conf` so it stays revoked across reboots). `wg-forge enable <name>` keeps the existing expiry — if it has already passed, push it out with `wg-forge setexpiry <name> <duration>` (or clear it with `never`), otherwise the next limit check will re-disable the client. Expiry time left is shown in `wg-forge list`, `wg-forge show`, and the web dashboard.

## Split tunneling

By default every client routes **all** its traffic through the VPN (`AllowedIPs = 0.0.0.0/0`, a full tunnel). To send only specific subnets through the VPN and leave the rest on the client's normal connection (a split tunnel), set the client routes:

```bash
wg-forge setroutes 10.0.0.0/8                 # only the 10.x range via VPN
wg-forge setroutes '10.0.0.0/8, 192.168.1.0/24'  # multiple subnets
wg-forge setroutes 0.0.0.0/0                  # back to a full tunnel
```

This is also asked during `wg-forge setup`. Existing clients keep their old routes until you re-share their config (`wg-forge show <name>`) or regenerate it.

## Requirements

- Linux (Debian/Ubuntu/Fedora/RHEL/Arch)
- Root
- `curl`, `perl`, `bc`, `openssl` — installed automatically if missing
- WireGuard — installed automatically by `wg-forge setup`
- Node.js 20+ — installed automatically if you opt into the web dashboard (x86_64, arm64, and armv7l)

`wg-forge setup` opens the WireGuard listen port and allows forwarding on the VPN interface when ufw or firewalld is active. If you run a different firewall, open the port yourself.

## Files

| Path                                  | Purpose              |
| ------------------------------------- | -------------------- |
| `/etc/wg-forge/config.conf`           | Server configuration |
| `/etc/wg-forge/web.conf`              | Web dashboard config |
| `/etc/wireguard/clients.conf`         | Client registry      |
| `/etc/wireguard/limits.conf`          | Per-client limits    |
| `/etc/wireguard/total_bandwidth.conf` | Lifetime usage       |
| `/etc/wireguard/keys/`                | Private keys         |
| `/opt/wg-forge-web/`                  | Web dashboard source |

## Uninstall

```bash
# Stop and remove services
systemctl stop wg-quick@wg0 wg-forge-web wg-forge-tracker wg-forge-checklimits.timer wg-forge-checklimits.service
systemctl disable wg-quick@wg0 wg-forge-web wg-forge-tracker wg-forge-checklimits.timer wg-forge-checklimits.service
rm -f /etc/systemd/system/wg-forge-web.service
rm -f /etc/systemd/system/wg-forge-tracker.service
rm -f /etc/systemd/system/wg-forge-checklimits.service
rm -f /etc/systemd/system/wg-forge-checklimits.timer
systemctl daemon-reload

# Remove wg-forge files
rm -f /usr/local/bin/wg-forge
rm -f /usr/local/bin/wg-forge-tracker
rm -rf /etc/wg-forge
rm -rf /opt/wg-forge-web

# Remove WireGuard config and client data (destructive — all peers lost)
wg-quick down wg0
rm -rf /etc/wireguard
```

To also remove WireGuard itself: `apt remove --purge wireguard wireguard-tools` (or `dnf`/`pacman` equivalent).

## Development

### Tests

The project has two test suites, both run on every push and pull request via [GitHub Actions](.github/workflows/ci.yml).

**CLI (bash)** — unit tests for the helper functions in `wg-forge`, written with [bats](https://github.com/bats-core/bats-core):

```bash
# Debian/Ubuntu: sudo apt-get install bats bc
bats test/
```

**Web dashboard (TypeScript)** — unit tests for the session and WireGuard data layers, written with [Vitest](https://vitest.dev/):

```bash
cd web
npm install
npm test          # run once
npm run test:watch
```

## License

MIT
