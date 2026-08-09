#!/bin/bash
# wg-forge installer
# Usage: curl -fsSL https://raw.githubusercontent.com/Arsh1a/wg-forge/main/install.sh | sudo bash

set -e

REPO="Arsh1a/wg-forge"
REF="${1:-main}"
BASE_URL="https://raw.githubusercontent.com/$REPO/$REF"

echo "╔══════════════════════════════╗"
echo "║    wg-forge  Installer       ║"
echo "╚══════════════════════════════╝"
echo ""

[ "$EUID" -ne 0 ] && echo "✗ Run as root" && exit 1

install_deps() {
    local PKGS=("$@")
    if command -v apt-get >/dev/null 2>&1; then
        apt-get update -qq && apt-get install -y "${PKGS[@]}"
    elif command -v dnf >/dev/null 2>&1; then
        dnf install -y "${PKGS[@]}"
    elif command -v yum >/dev/null 2>&1; then
        yum install -y "${PKGS[@]}"
    elif command -v pacman >/dev/null 2>&1; then
        pacman -Sy --noconfirm "${PKGS[@]}"
    else
        echo "✗ Could not install packages — unsupported package manager"
        echo "  Please install manually: ${PKGS[*]}"
        exit 1
    fi
}

MISSING=()
command -v wg      >/dev/null 2>&1 || MISSING+=(wireguard-tools)
command -v perl    >/dev/null 2>&1 || MISSING+=(perl)
command -v bc      >/dev/null 2>&1 || MISSING+=(bc)
command -v curl    >/dev/null 2>&1 || MISSING+=(curl)
command -v openssl >/dev/null 2>&1 || MISSING+=(openssl)

if [ ${#MISSING[@]} -gt 0 ]; then
    echo "Installing missing dependencies: ${MISSING[*]}"
    install_deps "${MISSING[@]}"
    echo ""
fi

echo "Downloading wg-forge..."
curl -fsSL "$BASE_URL/wg-forge"                         -o /usr/local/bin/wg-forge
curl -fsSL "$BASE_URL/wg-forge-tracker"                 -o /usr/local/bin/wg-forge-tracker

chmod 755 /usr/local/bin/wg-forge
chmod 755 /usr/local/bin/wg-forge-tracker
mkdir -p /etc/wg-forge

if [ -d /etc/systemd/system ]; then
    # Written straight to their destination — staging them under /tmp first let
    # a pre-planted symlink there redirect a root-owned write.
    for unit in wg-forge-tracker.service \
                wg-forge-checklimits.service \
                wg-forge-checklimits.timer \
                wg-forge-web.service; do
        curl -fsSL "$BASE_URL/$unit" -o "/etc/systemd/system/$unit"
        chmod 644 "/etc/systemd/system/$unit"
    done
    systemctl daemon-reload
    # The web unit is installed but not started — wg-forge setup does that.
    systemctl enable --now wg-forge-tracker
    systemctl enable --now wg-forge-checklimits.timer
    echo "✓ wg-forge-tracker service enabled and started"
    echo "✓ wg-forge-checklimits timer enabled (runs every 30 seconds)"
else
    echo "✗ systemd not found — start wg-forge checklimits manually via cron"
fi

# Download web source (built later if user wants web UI)
echo "Downloading web dashboard source..."
REPO_TMP=$(mktemp -d)
curl -fsSL "https://api.github.com/repos/$REPO/tarball/$REF" -o "$REPO_TMP/repo.tar.gz"
tar -xzf "$REPO_TMP/repo.tar.gz" -C "$REPO_TMP"
EXTRACTED_DIR=$(find "$REPO_TMP" -mindepth 1 -maxdepth 1 -type d | head -1)
if [ -n "$EXTRACTED_DIR" ] && [ -d "$EXTRACTED_DIR/web" ]; then
    rm -rf /opt/wg-forge-web
    mv "$EXTRACTED_DIR/web" /opt/wg-forge-web
    echo "✓ Web source saved to /opt/wg-forge-web"
else
    echo "⚠ Web source not found in tarball — web UI will not be available"
fi
rm -rf "$REPO_TMP"

echo "✓ wg-forge installed"
echo ""
echo "Next: sudo wg-forge setup"
