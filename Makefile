.PHONY: up down logs migrate seed test test-backend test-frontend build deploy deploy-local backup restore lint
.PHONY: deploy-dev live-dev sync-dev status-dev logs-dev rollback-dev
.PHONY: deploy-prod status-prod logs-prod rollback-prod backup-prod
APP := hiking-meals
APPCTL ?= $(HOME)/homelab-platform/appctl
COMPOSE_LOCAL := docker compose -f docker-compose.local.yml
SERVICE ?= all
BACKEND_MODE ?= container
FRONTEND_MODE ?= cached
BACKEND_PYTEST_ARGS ?=
FRONTEND_TEST_ARGS ?=
VENV_ACTIVATE ?= .venv/bin/activate

up:
	$(COMPOSE_LOCAL) up -d --build --wait
	$(COMPOSE_LOCAL) exec -T caddy caddy reload --config /etc/caddy/Caddyfile
down:
	$(COMPOSE_LOCAL) down
logs:
	$(COMPOSE_LOCAL) logs -f
migrate:
	$(COMPOSE_LOCAL) exec backend alembic upgrade head
seed:
	$(COMPOSE_LOCAL) exec backend python -m app.db.seed
test:
	@if [ "$(SERVICE)" = backend ]; then $(MAKE) test-backend; \
	elif [ "$(SERVICE)" = frontend ]; then $(MAKE) test-frontend; \
	elif [ "$(SERVICE)" = all ]; then $(MAKE) test-backend && $(MAKE) test-frontend; \
	else echo 'SERVICE must be backend, frontend or all'; exit 1; fi
test-backend:
	@if [ "$(BACKEND_MODE)" = host ]; then . $(VENV_ACTIVATE) && cd backend && pytest $(BACKEND_PYTEST_ARGS); \
	elif [ "$(BACKEND_MODE)" = container ]; then docker build -t $(APP)-backend-test backend && \
	  docker run --rm $(APP)-backend-test python -m pytest $(BACKEND_PYTEST_ARGS); \
	else echo 'BACKEND_MODE must be host or container'; exit 1; fi
test-frontend:
	@if [ "$(FRONTEND_MODE)" = local ]; then cd frontend && npm test -- $(FRONTEND_TEST_ARGS); \
	elif [ "$(FRONTEND_MODE)" = cached ]; then docker build --target test -t $(APP)-frontend-test frontend && \
	  docker run --rm $(APP)-frontend-test npm test -- $(FRONTEND_TEST_ARGS); \
	else echo 'FRONTEND_MODE must be local or cached'; exit 1; fi
lint: lint-backend
	cd frontend && npm run lint
build:
	cd frontend && npm run build
deploy: deploy-prod
deploy-local:
	bash scripts/deploy-prod.sh
backup:
	bash scripts/backup-db.sh
restore:
	bash scripts/restore-db.sh "$(FILE)"

deploy-dev live-dev sync-dev status-dev logs-dev rollback-dev:
	"$(APPCTL)" $(firstword $(subst -, ,$@)) $(APP) --ref "$(or $(REF),HEAD)"
deploy-prod status-prod logs-prod rollback-prod backup-prod:
	"$(APPCTL)" $(firstword $(subst -, ,$@)) $(APP) --env prod --ref "$(or $(REF),HEAD)"

RUFF ?= docker run --rm --user "$$(id -u):$$(id -g)" --mount "type=bind,source=$(CURDIR)/backend,target=/repo/backend" --workdir /repo ghcr.io/astral-sh/ruff:0.14.6
RELEASE_ENV ?= dev

.PHONY: format-backend lint-backend check-release
format-backend:
	$(RUFF) check --no-cache --extend-select I --fix backend

lint-backend:
	$(RUFF) check --no-cache --extend-select I backend

check-release: lint-backend
ifeq ($(RELEASE_ENV),prod)
	bash scripts/test-release.sh
else
	$(MAKE) test SERVICE=all BACKEND_MODE=container FRONTEND_MODE=cached
	docker run --rm $(APP)-frontend-test npm run lint
endif

.PHONY: release-dev
release-dev:
	"$(APPCTL)" release-dev $(APP) --ref "$(or $(REF),HEAD)"

# Shared Mac development commands
.PHONY: local local-stop local-restart local-logs local-status local-reset
local local-stop local-restart local-logs local-status local-reset:
	"$(APPCTL)" $@ hiking-meals --checkout .
