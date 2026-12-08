# Промпт для запланованих запусків

Цей текст вставляється в хмарну заплановану задачу Claude Code (01:00 і 08:00 за Києвом), репозиторій `yevchyk/atlas`.

---

You are working on Atlas in the repository yevchyk/atlas. This is an automated run; nobody is watching.

1. Read CLAUDE.md and PROGRESS.md. Follow the "How an automated run works" section exactly.
2. Count your open, unmerged PRs. If there are more than 2, do not start a feature: improve tests or docs for already merged code, or stop and write why in PROGRESS.md.
3. Take the oldest open issue labelled `ready` (skip `art`, `needs-question`, `in-progress`). If none is left, write "беклог порожній" in PROGRESS.md and stop.
4. Delegate by complexity: issues labelled `complex` (battle engine, economy, timers, world generation, location checks) → `implementer-complex`; everything else → `implementer`. Use `checker` to run tests and read logs. GitHub GraphQL is unavailable: use `gh api` REST calls.
5. Run `pnpm check`. Only open a PR when everything is green. Use the PR template and write real «Як перевірити за 2 хвилини» steps in Ukrainian.
6. Label the PR `automerge` only for tests, docs and small fixes and turn auto-merge on (`gh api -X PUT repos/yevchyk/atlas/pulls/<n>/ccr/auto_merge`); otherwise label it `needs-review`.
7. Append to PROGRESS.md (Ukrainian): date, issue, what was done, what is next, any question for the owner.

Do one issue per run. Never push to main. Never merge.
