---
name: template-pull
description: Bring this app up to the latest copier template release (copier update), absorbing what each release changed while keeping this app's behaviour, and open a PR. Use when asked to update or pull the template, take a template release, run copier update, or when a template release is announced.
---

# Pull a template update

This app was generated from a copier template; `.copier-answers.yml` records which release it is on (`_commit`). Never
edit that file by hand. The job is **not to bump a version**: it is to take what each release in range changed and fit
it into this app without breaking what the app does. A PR that only moves `_commit` is a failure; escalate instead.

Run it end to end without stopping to ask, and finish in one of the end states at the bottom.

## 1. Start clean, in a worktree

```bash
yarn template status                       # this app's release, the latest, the ones in between
git fetch origin
git worktree add ../<app>-template-vX.Y.Z -b chore/template-vX.Y.Z origin/main
cp .env ../<app>-template-vX.Y.Z/   # gitignored, so the worktree has none; the tests need its database URLs
cd ../<app>-template-vX.Y.Z && yarn install
```

Get a baseline: `yarn typecheck && yarn test:run` on the fresh worktree (or the last main CI run). A failure that is
already on main is not yours to blame on the update, and not yours to fix quietly inside it; note it in the PR.

## 2. Read what the releases change, before resolving anything

For every release in range (not just the endpoints; copier jumps straight to the latest), read its notes:

```bash
gh release view vX.Y.Z --repo <template owner/repo>      # or the template's CHANGELOG.md
```

Write down, per release, what it sells: features, fixes, CI changes, files it now owns, new dependencies, breaking
moves. That list is what the PR body is checked against, and it tells you which conflicts matter.

## 3. Update

```bash
yarn template pull            # copier update --trust --defaults --skip-tasks, then lists what needs attention
```

It prints the conflicted files, the `.rej` hunks copier could not place, and everything it changed. Review every changed
file, not only the conflicted ones: copier's text merge is structure-blind and has silently duplicated keys
(`runtimeConfig.public`) and whole CSS blocks (`@theme` in `main.css`).

To see the template's version of a file for this app (the authoritative "after"): `yarn template render --vcs-ref vX.Y.Z`
prints a folder with the template rendered with this app's answers.

## 4. Resolve

Copier writes diff3 markers: `<<<<<<< before updating` (this app), `||||||| last update` (old template),
`=======`, new template, `>>>>>>> after updating`. Decide per file from its history (`git log --oneline -- <file>`):

| The file | Resolution |
|---|---|
| Customised in this app | Keep this app's side |
| Untouched since it was generated | Take the template's side |
| Both (login page, CI workflow, nuxt.config) | Merge: keep the app's customisations and add the template's change |

Rules that come up every time:

- **`package.json` pins: keep this app's versions.** The app's own Renovate keeps them ahead of the template's. The
  exceptions: `@gallopsystems/agent-skills` is template-owned (take the template's), and a template pin that is a patch
  above ours in the same minor is safe to take. A dependency the template adds is not a conflict; keep it.
- **Template files assume the template's schema** (`first_name`/`last_name`, `deactivated_at`, numeric ids). Take the
  feature and rewrite it to this app's real schema; check against `server/db/db.d.ts`.
- **A moved convention is ported, not side-picked.** When a release moves something (factories into a shared file, a
  renamed env var), move this app's own entries into the new shape rather than losing them. Moving toward the template
  ends future churn, unless the app deliberately forked there.
- **`.rej` files**: a hunk copier could not place. `+` lines are the new template, `-` the old. Template intent → apply
  it by hand; a deliberate app customisation at that spot → keep the app's and say so. Check the lines around it too.
  Delete the `.rej` once the file reflects the decision. `.env.example` often gets one.
- **CI workflows**: diff them line by line (`git diff origin/main -- .github/`). Take the template's new jobs and gate
  (`ci-success`), keep the app's own jobs, secrets and deploy steps, and check that every script and job name they
  reference exists here.
- **A template change that is wrong for this app**: revert it here, say why in the PR, and if other apps would hit it
  too, fix it in the template with the `template-push` skill.

`git add` each resolved file (it stays `UU` until staged). Then:

```bash
yarn template check           # no markers, no .rej left
yarn install && yarn lint && yarn fmt:check && yarn typecheck && yarn test:run && yarn build
```

New template files can fail `fmt:check` on arrival, and a release that bumps Nuxt can drag dependency mismatches that
look like breakage; fix the drift, don't revert the template change. If a check fails, prove whether it fails on main
too before blaming the update.

Recover without destroying work: prefer `git checkout --ours/--theirs <file>`, `git rm --cached`; avoid `reset --hard`.

## 5. Commit and open the PR

`git add -A` (it must include `.copier-answers.yml`), commit as `chore: update to template vX.Y.Z`, push, and open a PR
with this body:

```
Version: vOLD → vNEW
Releases included: vA, vB, vNEW

What the template changed, and how it landed here:
- vA: <change> — applied / adapted as <how>
- vB: <CI change> — kept <X>, preserved this app's <Y>

Conflicts:
- <file>: kept this app's (customised) — <why>
- <file>: took the template's (untouched)
- <file>: merged — app <X> + template <Y>
- <file>.rej: applied by hand / skipped — <why>

Template changes reverted here: <file — why; template PR or "none">
Checks: lint / fmt / typecheck / tests / build — <pass, or the failure and proof it is on main too>
```

## End states

- **PR open, ready for review**: every release absorbed, every conflict explained, checks green (or failures proven to
  be on main). Do not merge it yourself.
- **PR open as a draft, escalated**: a conflict you cannot resolve safely. Push what you have and write the blocker in
  the body: which release, which file, the options, why you stopped. Never ship a bare version bump instead.
- **Nothing to do**: `yarn template status` says up to date.

Remove the worktree when the PR is merged: `git worktree remove ../<app>-template-vX.Y.Z`.
