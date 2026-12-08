#!/bin/sh
# setup/detect.sh — read-only project probe for the `setup` skill.
# Emits `key=value` lines to stdout (facts) and diagnostics to stderr.
# Read-only: writes nothing, so it is safe to run anywhere (no --dry-run needed).
# Usage: sh detect.sh [TARGET_DIR]   (default: current directory)
set -eu

DIR="${1:-.}"
cd "$DIR" 2>/dev/null || { echo "detect: cannot cd to $DIR" >&2; exit 2; }
have() { command -v "$1" >/dev/null 2>&1; }
has()  { [ -e "$1" ] && echo yes || echo no; }

echo "target_dir=$(pwd)"

# --- VCS & identity ----------------------------------------------------
if [ -d .git ] || git rev-parse --git-dir >/dev/null 2>&1; then
  echo "git_repo=yes"
  echo "default_branch=$(git symbolic-ref --short HEAD 2>/dev/null || echo main)"
  REMOTE=$(git remote get-url origin 2>/dev/null || echo "")
  echo "git_remote=$REMOTE"
  echo "git_user_email=$(git config user.email 2>/dev/null || echo "")"
  echo "core_hooks_path=$(git config core.hooksPath 2>/dev/null || echo "")"
  case "$REMOTE" in
    *github.com*)    echo "vcs=github";    echo "vcs_cli=gh"  ;;
    *gitlab*)        echo "vcs=gitlab";    echo "vcs_cli=glab";;
    *bitbucket*)     echo "vcs=bitbucket"; echo "vcs_cli=git" ;;
    "" )             echo "vcs=plain-git"; echo "vcs_cli=git" ;;
    * )              echo "vcs=unknown";   echo "vcs_cli=git" ;;
  esac
else
  echo "git_repo=no"; echo "vcs=none"; echo "vcs_cli=none"; echo "default_branch=main"
  echo "git_user_email="; echo "core_hooks_path="
fi
echo "gh_available=$(have gh && echo yes || echo no)"
if have gh; then
  GH_ACCT=$(gh auth status 2>&1 | awk '
    /Logged in to .* account / {
      acct = $0
      sub(/.*account /, "", acct)
      sub(/ .*/, "", acct)
      if (first == "") first = acct
    }
    /Active account: true/ && acct != "" { print acct; found = 1; exit }
    END { if (!found && first != "") print first }
  ' || true)
  echo "gh_active_account=$GH_ACCT"
else
  echo "gh_active_account="
fi
echo "glab_available=$(have glab && echo yes || echo no)"

# --- Existing scaffold (drives merge-vs-create) ------------------------
echo "has_agents_md=$(has AGENTS.md)"
echo "has_claude_md=$(has CLAUDE.md)"
echo "has_adapter=$(has project-adapter.md)"
echo "has_memory=$(has memory/MEMORY.md)"
echo "has_handoff=$(has HANDOFF.md)"
echo "has_mcp=$(has .mcp.json)"
if [ -f .mcp.json ]; then
  # names only; never read secrets. crude key scrape under mcpServers.
  NAMES=$(grep -oE '"[a-zA-Z0-9_-]+"[[:space:]]*:[[:space:]]*\{' .mcp.json 2>/dev/null \
          | sed -E 's/"([^"]+)".*/\1/' | grep -v mcpServers | tr '\n' ',' | sed 's/,$//')
  echo "mcp_servers=$NAMES"
fi

# --- Stack + gate_command guess ---------------------------------------
STACK=none; GATE=""
if [ -f package.json ]; then
  STACK=node
  T=$(grep -qE '"test"[[:space:]]*:' package.json && echo "npm test" || echo "")
  L=$(grep -qE '"lint"[[:space:]]*:' package.json && echo "npm run lint" || echo "")
  Y=$(grep -qE '"(typecheck|type-check|tsc)"[[:space:]]*:' package.json && echo "npm run typecheck" || echo "")
  GATE=""
  for cmd in "$T" "$L" "$Y"; do
    [ -n "$cmd" ] || continue
    if [ -n "$GATE" ]; then GATE="$GATE && $cmd"; else GATE="$cmd"; fi
  done
elif [ -f pyproject.toml ] || [ -f setup.cfg ] || [ -f tox.ini ]; then
  STACK=python; GATE="pytest -q"
  grep -rqiE 'ruff' pyproject.toml 2>/dev/null && GATE="ruff check . && pytest -q"
elif [ -f go.mod ]; then
  STACK=go; GATE="go vet ./... && go test ./..."
elif [ -f Cargo.toml ]; then
  STACK=rust; GATE="cargo clippy -- -D warnings && cargo test"
elif [ -f Gemfile ]; then
  STACK=ruby; GATE="bundle exec rspec"
elif [ -f pom.xml ]; then
  STACK=java-maven; GATE="mvn -q verify"
elif [ -f build.gradle ] || [ -f build.gradle.kts ]; then
  STACK=java-gradle; GATE="./gradlew check"
fi
echo "stack=$STACK"
echo "gate_command_guess=$GATE"

echo "detect: done" >&2
