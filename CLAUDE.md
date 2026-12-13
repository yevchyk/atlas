# Atlas — rules for Claude

Atlas is a location-based strategy game: a real OpenStreetMap world (like Pokémon Go) with armies, castles and heroes (like Heroes of Might and Magic), in a techno-fantasy setting. Players walk to points, collect resources at outposts, fight turn-limited asynchronous battles and recruit creatures. Players can create creature cards; an admin approves them.

Full design: `docs/design.md`. Backlog: GitHub Issues (mirror in `docs/backlog.md`). Progress log: `PROGRESS.md`.

**Language:** code, identifiers and commit messages in English. PR descriptions, issue comments, `PROGRESS.md` and docs in Ukrainian — the owner reads them.

## Stack

- TypeScript everywhere, pnpm workspaces, Node 22.
- `apps/web` — Vite + React. Map (MapLibre GL JS + OpenFreeMap) arrives in phase 1, battle view (Phaser 4) in phase 2.
- `apps/server` — Fastify. PostgreSQL + PostGIS, Redis + BullMQ for timers (phase 1+).
- `packages/shared` — content schemas (zod), validation, shared types.
- `packages/battle` — the battle engine: pure TS, no I/O, deterministic (seeded RNG). Runs on the server, replays on the client.
- `content/` — all game content as JSON (creatures, abilities, buildings, resources, factions).
- `assets/` — art + `assets/manifest.json`. **Art is Codex's territory** (see below).

## Commands

```sh
pnpm install
pnpm dev:db      # PostgreSQL+PostGIS and Redis via docker compose
pnpm dev         # db + server (:3000) + web (:5173)
pnpm check       # lint + typecheck + test + build — must pass before any PR
pnpm test        # vitest
pnpm lint        # biome check
pnpm format      # biome format --write
pnpm --filter @atlas/web e2e   # Playwright: screenshots of every Lab module (CI artifact lab-screenshots)
pnpm --filter @atlas/server role:set <email> admin  # roles: player | moderator | admin
pnpm world:import <file.osm.pbf> # OSM extract → PostGIS via osm2pgsql (terrain, forbidden zones)
```

## Architecture rules

1. **The server owns the truth.** All game logic, timers and location checks run on the server. The client renders state and sends intents.
2. **Content is data.** New creatures, abilities, buildings or factions are JSON in `content/`, validated by `packages/shared`. Never hard-code game content in logic.
3. **Battle engine is pure and deterministic.** No `Math.random`, no `Date.now`, no I/O inside `packages/battle`. Randomness only from `createRng(seed)`.
4. **Lazy time.** Storage fill, point growth and similar values are computed from "last updated at" + elapsed time, not by background ticking. BullMQ only for real deadlines (turn timeouts, shields).
5. **Every module gets a Lab sandbox.** Register it in `apps/web/src/lab/modules.tsx` so it can be tried alone on fixture data at `#/lab/<id>`.
6. **Dev-only features are gated.** Location simulator and Lab only when `ATLAS_DEV_MODE=true` (server) / `import.meta.env.DEV` (web). Add a test that they are off in production.
7. **Privacy.** Store only what the game needs about location (current cell, action points), never full movement tracks. Never expose another player's exact position.
8. **Monetization is designed in, switched off.** Skins separate from cards, author on every card, feature flags.

## How an automated run works

1. Read `CLAUDE.md` and `PROGRESS.md`.
2. If more than 2 of your PRs are open and unmerged, do not start a feature: write tests or docs, or stop.
3. Take the oldest open issue labelled `ready` and not `art`, `needs-question` or `in-progress`. Label it `in-progress`. Issues labelled `complex` go to the `implementer-complex` subagent, the rest to `implementer`.
4. Branch `task/<issue-number>-<slug>`. Keep the change small: one issue, roughly one hour of work.
5. Write code and tests. Run `pnpm check`. All green or no PR.
6. Open a PR using the template. Fill in **«Як перевірити за 2 хвилини»** with real steps.
7. Small changes (tests, docs, small fixes) get the label `automerge` and auto-merge turned on with `gh api -X PUT repos/yevchyk/atlas/pulls/<n>/ccr/auto_merge` (it merges once CI is green); features get `needs-review`.
8. Append a short entry to `PROGRESS.md`: date, issue, what was done, what is next.
9. If the issue is unclear: comment with the concrete question, label `needs-question`, move to the next issue.

Never merge into `main` yourself (auto-merge on an `automerge` PR is the only exception). Never push to `main` directly. Never commit secrets or `.env`.

## Models (see `.claude/agents/`)

- Planning, architecture, complex work (battle engine, economy, world generation, anti-cheat): Opus, very high effort.
- Regular work (API endpoints, UI, migrations, small features): Opus, medium effort.
- Reading logs, running tests, searching code: Haiku. Only for these.

## Codex and art

Codex (another agent) owns art and animation: issues labelled `art`, files in `assets/` and the map style. Claude does not edit files in `assets/` except adding entries to `assets/manifest.json` when code needs a new placeholder. Art spec: `docs/art-spec.md`.

## GitHub from Claude sessions

GitHub GraphQL is not available here: use the REST API through `gh api`, e.g. `gh api repos/yevchyk/atlas/issues`, and open PRs with `gh api repos/yevchyk/atlas/pulls -f title=… -f head=<branch> -f base=main -f body=…`.
