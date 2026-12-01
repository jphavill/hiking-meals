# Hiking Meals agent notes

- This app is independent of `../exercise-log`; inspect only targeted reference files.
- Python: activate `.venv` before host tooling. Use Python 3.12+ (`python3.14` on this Mac).
- Backend: thin routes, typed Pydantic contracts, SQLAlchemy models, transactional services.
- Authoritative calculations use Decimal, never float. Unknown nutrients remain null.
- Trip items contain immutable nutrition/ingredient snapshots. Refresh is explicit.
- All existing-trip mutations require a revision; update it atomically or return 409.
- Complete meal replacements and import commits must be atomic.
- Frontend visual/table editors share one draft; never lose unsaved edits on failure.
- Run `make test`, `make build`, and clean migration checks after changes.
- Local Compose defaults to 127.0.0.1:8004. Managed development runs on darman (`d`) and production runs on jasonhome (`jh`).
- Production releases use the homelab platform test gate. Verify the environment link, commit hash, and commit time in Odin after a managed deployment.
- The public route uses the managed production database. Keep local data, private workbooks, and backups off that instance.
- Do not implement deferred consumption/auth/cloud/optimization features.
