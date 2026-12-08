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

Лабораторія (лише в режимі розробки): http://localhost:5173/#/lab

Перед PR: `pnpm check`.

## Ліцензії арту

Усі асети з джерелами й ліцензіями — у `assets/manifest.json`. Дані карти © OpenStreetMap contributors.
