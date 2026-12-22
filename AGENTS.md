# Lifelog

A private log for one person. Read `CONTEXT.md` for the words and `docs/adr/` for why things are the way they are.

## Where code lives

`routes -> services -> crud -> db`. A layer imports only the ones below it, and `lint-imports` checks that.

| Part | Rule |
| --- | --- |
| `lifelog/api/` | Thin. Check input, make one call, shape the answer. |
| `lifelog/services/` | Every business rule. One concept per module. |
| `lifelog/crud/` | Every query, and nothing else. |
| `lifelog/parsing/`, `lifelog/sources/` | Adapters for the outside world. They never touch storage. |
| `lifelog/timeline.py` | Pure time arithmetic. |
| `web/` | Static Next.js. `lib/time.ts` is the only place that builds dates. |

- Never store a derived fact. Membership, totals and visit counts are worked out when asked for.
- Category names and colours are data. `Shell` writes each one's `c-<key>` class; use a `tone-` class for anything that isn't a category.
- Never let Alembic rebuild `entries` (batch mode). Dropping the old table would cascade into every linked person and food.
- `services/entries.set_time` is the only code that writes an entry's time.
- Change a table by adding a migration: `uv run alembic revision --autogenerate -m "..."`.
- Planned work is in `TODO.md`. Remove an item when it ships.
- No real entries, names or addresses in code, tests or commits.

## Check your work

```bash
uv run ruff check . && uv run ruff format --check . && uv run lint-imports && uv run pytest -q
cd web && npm run typecheck && npm run build && npm run smoke
```
