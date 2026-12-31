.PHONY: help
help: ## List targets
	@grep -E '^[a-z-]+:.*##' Makefile | sed 's/:.*## /\t/'

# Agent check gates (agent-arche): every tool runs in a container. node_modules lives in a
# Docker volume named after this checkout's folder, so worktrees never share it.
# Git Bash on Windows would rewrite /w into a Windows path.
export MSYS_NO_PATHCONV = 1
NODE_MODULES_VOLUME := $(shell basename "$(CURDIR)" | tr -c "A-Za-z0-9_.-" "-")node-modules
NODE_RUN = docker run --rm -e COREPACK_ENABLE_DOWNLOAD_PROMPT=0 -v "$(CURDIR):/w" -v "$(NODE_MODULES_VOLUME):/w/node_modules" -w /w node:22-alpine

.PHONY: ci-fast ci
ci-fast: ## Agent fast check: check lint
	$(NODE_RUN) sh -c "corepack enable && { [ -d node_modules/.bin ] || pnpm install --frozen-lockfile; } && pnpm check && pnpm lint"

ci: ## Everything CI runs
	$(NODE_RUN) sh -c "corepack enable && pnpm install --frozen-lockfile && pnpm check && pnpm lint && pnpm build && pnpm test"
