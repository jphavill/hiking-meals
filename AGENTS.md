# Hiking Meals agent notes

## Routine project commands

Run `make format-backend` to apply Ruff's safe fixes. Run `./scripts/flow test` for local release checks.
Dev and prod releases use local checks on the Mac before contacting the deployment host.
Use `make check-release RELEASE_ENV=prod` to run the production checks locally. Stage intended files, then use
`./scripts/flow publish -m "message"` to commit and push, or
`./scripts/flow release-dev -m "message"` to apply Ruff fixes, test locally, push, deploy to dev, and verify in Odin.
Use `./scripts/flow deploy-dev <ref>` for a published commit. For verification alone,
use `./scripts/flow verify dev <ref>` or `./scripts/flow verify prod <ref>`.
Report the single result line. On failure, read the tail of the reported log.

- This app is independent of `../exercise-log`; inspect only targeted reference files.
- Python: activate `.venv` before host tooling. Use Python 3.12+ (`python3.14` on this Mac).
- Backend: thin routes, typed Pydantic contracts, SQLAlchemy models, transactional services.
- Authoritative calculations use Decimal, never float. Unknown nutrients remain null.
- Trip items contain immutable nutrition/ingredient snapshots. Refresh is explicit.
- All existing-trip mutations require a revision; update it atomically or return 409.
- Complete meal replacements and import commits must be atomic.
- Frontend visual/table editors share one draft; never lose unsaved edits on failure.
- Run `make test`, `make build`, and clean migration checks after changes.
- Legacy local Compose defaults to 127.0.0.1:8004. Managed development runs on darman (`d`) and production runs on jasonhome (`jh`).
- Production releases use the homelab platform test gate. Verify the environment link, commit hash, and commit time in Odin after a managed deployment.
- The public route uses the managed production database. Keep local data, private workbooks, and backups off that instance.
- Do not implement deferred consumption/auth/cloud/optimization features.

## Everyday development on the Mac

Prefer `make local` from the repository root for everyday edits. Use the printed loopback URL.
Angular runs on the Mac with live reload and proxies `/api` to FastAPI in Docker with automatic reload.
For managed apps, use `make live-dev` for cross-device previews of uncommitted edits on darman.
Keep the watcher running while editing. Use `make deploy-dev REF=<commit>` for a published commit.
PostgreSQL data persists across local restarts. Use `make local-reset` only when explicitly asked to erase the local database.

Keep the launcher running while editing. Use `make local-status` to check readiness and
`make local-restart` after dependency or build configuration changes. Stop with Ctrl+C or `make local-stop`.

## Shared tooling

Implement shared development behavior in `~/homelab-platform`. For changes to files across apps,
update the canonical `fullstack-app-template` and add a versioned migration in `homelab-platform/upgrades.py`.
From the platform directory, check `./appctl template-status` and preview `./appctl upgrade --all --dry-run`
before applying upgrades. Preserve project-specific commands and release checks.
