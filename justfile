set shell := ["bash", "-euo", "pipefail", "-c"]

default: check

# Everything CI runs, in CI's order.
check: lint typecheck test validate tokens-check registry-validate build-registry site site-smoke

lint:
    bun run lint

typecheck:
    bun run typecheck

test:
    bun run test

# The item contract, checked mechanically.
validate:
    bun scripts/validate-registry.ts

# Regenerate every item's cssVars and the playground token stylesheet from registry/tradecn/tokens.json.
tokens:
    bun scripts/sync-tokens.ts

tokens-check:
    bun scripts/sync-tokens.ts --check

# Regenerate the agent kit's item index from registry.json. scripts/agent-kit.test.ts fails while it is stale.
agent-kit:
    bun scripts/agent-kit.ts

# Refresh registry/tradecn/builtins.lock.json from ui.shadcn.com for the locked styles.
lock-builtins:
    bun scripts/builtins-lock.ts

lock-builtins-check:
    bun scripts/builtins-lock.ts --check

registry-validate:
    bun run registry:validate

# From empty, so an item a branch dropped never lingers there for the consumer matrix to install.
# Flatten registry.json to public/r for the hosted path.
build-registry:
    bun run registry:build

dev:
    cd playground && bun run dev

# Switch the playground to another shadcn style, e.g. `just style radix nova`.
style base preset:
    bun scripts/switch-style.ts {{base}} {{preset}}

# Run the browser bench. Writes bench/results only with --machine "<name>".
bench *args:
    bun scripts/bench.ts {{args}}

# The agent kit eval (bench/agent-kit/README.md): Copilot CLI builds screens in a consumer with the kit installed
# and in one without it, and each screen is graded against the item contract.
eval-agent-kit *args:
    bun scripts/eval/agent-kit.ts {{args}}

# Render tradecn.dev into site/dist: the pages from registry.json, version.txt, and docs/, and the
# embedded previews from playground/src/demos through a Vite build of the playground. Twice, as the
# release job publishes it: the root, and this release's own tree under site/dist/vX.Y.Z/.
site:
    rm -rf site/dist
    cd playground && bun run build:embed
    bun scripts/site/build.ts
    bun scripts/site/build.ts --base "/v$(cat version.txt)" --out "site/dist/v$(cat version.txt)"

# Open the built site in a browser: every preview mounts, sizes itself, and shows its code.
site-smoke:
    bun scripts/site/smoke.ts

# Installs public/r into the committed consumer, typechecks, builds and runs the smoke scenes, then puts the
# fixture back. `--latest` uses shadcn@latest instead of the committed consumer.
# The real-CLI install proof for one style: radix-nova, base-mira or base-vega.
matrix style *args:
    bash scripts/ci/consumer-matrix.sh {{style}} {{args}}

# Install by an exact commit or tag through the GitHub form, the path a #ref pin takes.
github-form ref:
    bash scripts/ci/github-form.sh {{ref}}

# The pull-request title and body check, as CI runs it; prints the release the squash would cut.
pr-check title body="":
    PR_TITLE={{quote(title)}} PR_BODY={{quote(body)}} bun scripts/ci/pull-request.ts

# The tradecn.dev stack (infra/). Synth needs no credentials; diff and deploy need the account's.
infra-synth:
    bun run --cwd infra synth

infra-diff:
    bun run --cwd infra diff

# Break-glass. The infra workflow deploys on push to main.
infra-deploy:
    bun run --cwd infra deploy

# One-time: the GitHub Actions deploy role, the production environment, and the role secret.
setup-oidc:
    bash scripts/infra/setup-oidc.sh
