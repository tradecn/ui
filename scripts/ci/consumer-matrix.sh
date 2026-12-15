#!/usr/bin/env bash
# Install the flattened registry (public/r) into a clean consumer of one shadcn style,
# then typecheck, build, and run the smoke scenes in a browser.
#   scripts/ci/consumer-matrix.sh <style> [--latest]
# --latest regenerates the consumer from scratch with shadcn@latest instead of the committed fixture.
set -euo pipefail
style="${1:?style (radix-nova|base-mira|base-vega)}"
latest="${2:-}"
root="$(cd "$(dirname "$0")/../.." && pwd)"
shadcn="shadcn@$(bun -e 'console.log(require("'"$root"'/package.json").devDependencies.shadcn)')"
[ "$latest" = "--latest" ] && shadcn="shadcn@latest"

# The smoke run previews the consumer on a fixed port, so two runs at once, or a preview a killed run left
# behind, would collide there an install and a build later. Say so before any of that.
if (exec 3<>/dev/tcp/127.0.0.1/4173) 2>/dev/null; then
  echo "port 4173 is in use: another matrix run, or a vite preview one left behind. Run one style at a time." >&2
  exit 1
fi

# The CLI fetches from ui.shadcn.com; one timeout should not fail a run.
retry() {
  local n
  for n in 1 2 3; do
    "$@" && return 0
    echo "attempt $n failed: $*" >&2
  done
  return 1
}

if [ "$latest" = "--latest" ]; then
  work="$(mktemp -d)"
  base="${style%%-*}"; preset="${style##*-}"
  init_consumer() {
    rm -rf "$work/consumer"
    bunx "$shadcn" init -t vite -b "$base" -p "$preset" -n consumer -c "$work" -y --no-monorepo
  }
  retry init_consumer
  fixture="$work/consumer"
  # Base UI styles default to hugeicons, whose package imports two files under the wrong letter case
  # and cannot be bundled on a case-sensitive filesystem. The icon library is not what this tests.
  bun -e 'const f=process.argv[1]+"/components.json";const j=JSON.parse(require("fs").readFileSync(f,"utf8"));j.iconLibrary="lucide";require("fs").writeFileSync(f,JSON.stringify(j,null,2)+"\n")' "$fixture"
  bun add --cwd "$fixture" lucide-react
else
  fixture="$root/fixtures/consumers/$style"
  # The run rewrites the committed fixture (package.json, the stylesheet, main.tsx), and puts it back on exit,
  # so it starts only from a fixture with nothing uncommitted for that to lose.
  if [ -n "$(git -C "$root" status --porcelain --untracked-files=no -- "fixtures/consumers/$style")" ]; then
    echo "fixtures/consumers/$style has uncommitted changes. Commit them first, or, if a killed run left them, git checkout -- fixtures/consumers/$style" >&2
    exit 1
  fi
  trap 'git -C "$root" checkout -- "fixtures/consumers/$style"' EXIT
  # Start where CI's fresh checkout starts: what an earlier run installed would otherwise be typechecked and built
  # again, an item this branch dropped included.
  rm -rf "$fixture/src/components" "$fixture/src/lib" "$fixture/src/hooks" "$fixture/src/smoke" "$fixture/public" "$fixture/playwright.config.ts" "$fixture/smoke.spec.ts" "$fixture/.github"
  bun install --frozen-lockfile --cwd "$fixture"
fi

# A theme overwrites the consumer's whole palette, so it does not go in with everything else: the
# scenes would all be judged under it, and with two themes the last one in would be the only one
# tested. Themes are held back and installed one at a time, after the plain run.
items=()
themes=()
for f in "$root"/public/r/*.json; do
  [ -e "$f" ] || continue # bash keeps a glob that matches nothing as the pattern itself
  case "$(basename "$f")" in
    registry.json) ;;
    *)
      if [ "$(bun -e 'console.log(require(process.argv[1]).type)' "$f")" = "registry:theme" ]; then themes+=("$f"); else items+=("$f"); fi
      ;;
  esac
done
if [ "${#items[@]}" -eq 0 ]; then echo "no built items in public/r: run just build-registry first" >&2; exit 1; fi

retry bunx "$shadcn" add -y -o -c "$fixture" "${items[@]}"

mkdir -p "$fixture/src/smoke"
cp "$root"/fixtures/smoke/scenes/*.tsx "$fixture/src/smoke/" 2>/dev/null || true
cp "$root/fixtures/smoke/dialog-focus/${style%%-*}.tsx" "$fixture/src/smoke/column-menu-focus.tsx"
# Exercise the same copyable recipes shown in the docs against every installed style.
bun -e 'const { consumerImports } = await import(process.argv[1] + "/scripts/site/build.ts"); await Bun.write(process.argv[2] + "/src/smoke/recipes/blotter-actions.tsx", consumerImports(await Bun.file(process.argv[1] + "/playground/src/demos/blotter-actions.tsx").text()))' "$root" "$fixture"
bun -e 'const { consumerImports } = await import(process.argv[1] + "/scripts/site/build.ts"); await Bun.write(process.argv[2] + "/src/smoke/recipes/audit-trail.tsx", consumerImports(await Bun.file(process.argv[1] + "/playground/src/demos/audit-trail.tsx").text()))' "$root" "$fixture"
bun -e 'const { consumerImports } = await import(process.argv[1] + "/scripts/site/build.ts"); await Bun.write(process.argv[2] + "/src/smoke/recipes/instrument-search.tsx", consumerImports(await Bun.file(process.argv[1] + "/playground/src/demos/instrument-search.tsx").text()))' "$root" "$fixture"
for demo in workspace workspace-tab-controls data-grid-defaults data-grid-shared-defaults; do
  bun -e 'const { consumerImports } = await import(process.argv[1] + "/scripts/site/build.ts"); await Bun.write(process.argv[2] + "/src/smoke/recipes/" + process.argv[3] + ".tsx", consumerImports(await Bun.file(process.argv[1] + "/playground/src/demos/" + process.argv[3] + ".tsx").text()))' "$root" "$fixture" "$demo"
done
cp "$root/fixtures/smoke/main.tsx" "$fixture/src/main.tsx"
cp "$root/fixtures/smoke/playwright.config.ts" "$fixture/playwright.config.ts"
cp "$root/fixtures/smoke/smoke.spec.ts" "$fixture/smoke.spec.ts"
# The page a workspace popout opens; a consumer serves its own.
mkdir -p "$fixture/public"
cp "$root/fixtures/smoke/popout.html" "$fixture/public/popout.html"
[ "$latest" = "--latest" ] && bun add -d --cwd "$fixture" @playwright/test

# Tailwind leaves gitignored files out when it looks for class names, and the committed fixtures
# gitignore every directory the CLI installs into. Left alone, the page gets no utility CSS for
# anything tradecn or shadcn put there: a grid with no height and no overflow runs to 1,224 px and
# covers the scenes under it, and every check that only asks "is it visible" still passes. Naming
# the directories puts them back. A consumer's own src is not ignored, so this is the rig's problem
# and not theirs; a --latest consumer lives outside the repository and never had it.
if ! grep -q '^@source "./components";$' "$fixture/src/index.css"; then
  printf '\n@source "./components";\n@source "./hooks";\n@source "./lib";\n@source "./smoke";\n' >> "$fixture/src/index.css"
fi

cd "$fixture"
# Typecheck the consumer. Errors in files tradecn installed (or in the smoke scenes) fail the job;
# errors in the consumer's own shadcn files are upstream's and are reported, not blamed on tradecn.
bun "$root/scripts/ci/typecheck-consumer.ts" "$fixture"
bunx vite build
if [ -n "${CI:-}" ]; then bunx playwright install --with-deps chromium; else bunx playwright install chromium; fi
bunx playwright test

# Each theme on its own, the way someone would install it: add it, rebuild, run every test again
# under it, and one more that reads the theme's values back out of the browser. Bash 3.2 on macOS
# calls an empty array unset under `set -u`, hence the count first.
if [ "${#themes[@]}" -gt 0 ]; then
  for theme in "${themes[@]}"; do
    name="$(basename "$theme" .json)"
    echo "== theme: $name"
    retry bunx "$shadcn" add -y -o -c "$fixture" "$theme"
    bunx vite build
    TRADECN_THEME="$name" TRADECN_THEME_JSON="$theme" bunx playwright test
  done
fi
