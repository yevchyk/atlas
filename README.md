# Atlas

Геолокаційна стратегія в сетингу техно-фентезі: реальна карта, як у Pokémon Go, і армії, замки та герої, як у «Героях».

- Дизайн: [`docs/design.md`](docs/design.md)
- Беклог: [`docs/backlog.md`](docs/backlog.md)
- Журнал: [`PROGRESS.md`](PROGRESS.md)
- Правила для Claude: [`CLAUDE.md`](CLAUDE.md)
- Арт: [`docs/art-spec.md`](docs/art-spec.md)

## Запуск

Потрібні Node 22, pnpm 10 і Docker.

```sh
pnpm install
cp .env.example .env
pnpm dev          # база, Redis, сервер :3000, клієнт :5173
```

Міграції бази: `pnpm migrate`. Тестові дані: `pnpm seed <сценарій>` (без назви — список сценаріїв; очищає базу, працює лише з `ATLAS_DEV_MODE=true`). Сервер читає `.env` з кореня репозиторію.

Гра для людей, з окремими акаунтами й без режиму розробника: `pnpm beta`, подробиці в [docs/beta.md](docs/beta.md).

Типи місцевості гра бере з тих самих тайлів, з яких намальована мапа (раз на тайл, далі з бази). Точніші дані, разом із меморіалами й приватними територіями: `pnpm world:import <файл.osm.pbf>` (потрібен `osm2pgsql`: `apt install osm2pgsql` або `brew install osm2pgsql`). Для пробі є маленький справжній витяг Ліхтенштейну: `pnpm world:import apps/server/test/fixtures/osm/liechtenstein-2013-08-03.osm.pbf`. Україна цілком — з https://download.geofabrik.de/europe/ukraine.html (≈1,5 ГБ, імпорт кілька хвилин).

Тести з базою даних запускаються, якщо задано `TEST_DATABASE_URL` — адмін-підключення до PostgreSQL з PostGIS (кожен тестовий файл створює й видаляє власну базу):

```sh
TEST_DATABASE_URL=postgres://atlas:atlas@localhost:5432/postgres pnpm test
```

Лабораторія (лише в режимі розробки): http://localhost:5173/#/lab

Перед PR: `pnpm check`.

## Ліцензії арту

Усі асети з джерелами й ліцензіями — у `assets/manifest.json`. Дані карти © OpenStreetMap contributors.
