DATABASE_URL ?= postgresql://postgres:postgres@localhost:55432/rituallens
export DATABASE_URL

.PHONY: setup dev lint typecheck test eval smoke build audit db-up db-setup seed demo

setup:
	corepack pnpm install --frozen-lockfile --ignore-scripts

dev:
	corepack pnpm dev

lint:
	corepack pnpm lint

typecheck:
	corepack pnpm typecheck

test:
	corepack pnpm test

eval:
	corepack pnpm eval:ci

smoke:
	node scripts/smoke.mjs

build:
	corepack pnpm build

audit:
	corepack pnpm audit --prod --audit-level=high

db-up:
	docker compose up -d postgres
	@for i in $$(seq 1 40); do docker compose exec -T postgres pg_isready -U postgres >/dev/null 2>&1 && exit 0; sleep 0.5; done; exit 1

db-setup: db-up
	corepack pnpm db:setup

seed: db-setup
	HF_HUB_DISABLE_XET=1 corepack pnpm seed

demo: setup seed
	@echo "Run 'make dev' and open http://localhost:3000/v1"
