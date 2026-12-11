#!/bin/sh
# Copy repo hooks into .git/hooks. Does not change git config.
# Safe to run from npm prepare when this directory is not a checkout.

git_dir=$(git rev-parse --git-dir 2>/dev/null) || exit 0
root=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
cd "$root" || exit 0

hooks="$git_dir/hooks"
mkdir -p "$hooks"

install_hook() {
  name="$1"
  marker="$2"
  src="scripts/git-hooks/$name"
  dest="$hooks/$name"
  if [ ! -f "$src" ]; then
    echo "Missing $src" >&2
    exit 1
  fi
  if [ -f "$dest" ] && ! grep -q "$marker" "$dest" 2>/dev/null; then
    echo "Left existing $dest in place."
    return 0
  fi
  cp "$src" "$dest"
  chmod +x "$dest"
}

install_hook pre-commit "check-conflict-markers.sh"
install_hook pre-push "npm run typecheck"
