# Repository instructions for AI agents

## Version bumps

This repo tracks an independent semantic version per deployable component — not a single
repo-wide version:

- `admin-web/package.json` → `version` — shown in the admin app's fixed footer (`AppFooter`)
- `api/package.json` → `version` — returned by `GET /health`

**Before committing any change that touches one of these directories, bump that component's
own `version` field.** A patch bump for routine changes; use your judgement for larger ones.
Components are versioned independently — changing `api` doesn't warrant bumping `admin-web`
or vice versa. This is what lets `/health` and the admin footer tell you, at a glance, exactly
what's actually deployed when debugging a production issue.

The Chrome extension and the ambient-control firmware live in their own repositories
(`smarbos/brisa-chrome-extension`, `smarbos/brisa-ambient-control`) and are versioned there.

`guest-web` is not part of this scheme — no manual version bump needed there. It's identified
by git commit hash instead (shown in its fixed footer, `AppFooter`), baked in automatically at
deploy time from `VITE_COMMIT_HASH` (see `guest-web/Dockerfile` and
`.github/workflows/deploy.yml`), not something you set by hand.

## The /ayuda help page

`admin-web/src/help/` is the reservations team's help: what each screen is for, what the system
does on its own (messages, reminders, confirmations) and what it does not. **A change to anything
the team sees or relies on — a screen, a button, a message, a reminder, a default — updates
`helpContent.tsx` in the same commit**, so the page never describes behaviour that's gone. Fixed
numbers it quotes from the API (the 5-minute email wait, the 30-day link expiry, ...) live in
`helpFacts.ts`, each with a pointer to where the API defines it; change both together.
