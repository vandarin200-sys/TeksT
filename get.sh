#!/bin/bash
# One command install of TeksT on macOS:
#   curl -fsSL https://raw.githubusercontent.com/ScanR/TeksT/master/get.sh | bash
# Downloads the latest release, checks it and starts its installer. Arguments
# go to the installer: ... | bash -s -- --uxp
# Everything is in a function: a download cut short runs nothing.
main() {
  set -euo pipefail
  local release="${TYPER_RELEASE_URL:-https://github.com/ScanR/TeksT/releases/latest/download}"
  # Not local: the trap runs after this function has returned
  work="$(mktemp -d)"
  trap 'rm -rf "$work"' EXIT

  curl -fL --retry 2 --progress-bar -o "$work/TeksT.zip" "$release/TeksT.zip"
  # Older releases have no checksum file
  if curl -fsSL --retry 2 -o "$work/TeksT.zip.sha256" "$release/TeksT.zip.sha256"; then
    (cd "$work" && shasum -a 256 -c TeksT.zip.sha256 >/dev/null) || { echo 'The download of TeksT is damaged: run this command again.' >&2; exit 1; }
  fi
  unzip -q "$work/TeksT.zip" -d "$work/package"

  # Under "curl | bash" the standard input is the script: the menu reads the terminal
  if (exec </dev/tty) 2>/dev/null; then
    bash "$work/package/installer/install_mac.sh" "$@" </dev/tty
  else
    bash "$work/package/installer/install_mac.sh" "$@"
  fi
}

main "$@"

