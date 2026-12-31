---
name: template-push
description: Contribute a change made in this app back to the copier template it was generated from, generalised so every app gets it, validated by rendering the template, and opened as a PR on the template repo. Use when asked to upstream, push or contribute a fix or pattern to the template, or when a fix here belongs in every app.
---

# Push a change to the template

Every app generated from the template gets its fixes through `copier update` (the `template-pull` skill). A fix made
here reaches the others only if it goes into the template. This skill ports it there.

Not for: `layers/gallop-ui` (use `yarn ui:push`), or anything only this app needs.

## 1. Decide what goes up

Start from what the user points at: a commit, a PR, some files, or "this fix". Read the change
(`git show <sha>`, `gh pr diff <n>`) and sort it:

- **Generic**: a bug fix or hardening in scaffold code (`server/utils/db.ts`, auth, test-utils, CI, configs), a tooling
  improvement, a pattern every app should start with. This goes up.
- **This app's**: domain code, client names, this app's tables, its copy and styling. This stays.

A change that mixes both goes up in part: only the generic hunks. If the split is not clear, ask the user once, with
the hunks you would take and the ones you would leave. Nothing that names a client, a domain, a person, a database or a
secret may go into the template: every client's app is generated from it.

## 2. Get a template checkout

```bash
yarn template checkout contrib/<short-name>    # a worktree of the template, new branch off its main; prints the path
```

Work in that path (call it `$TPL`). `$TPL/copier.yml` holds the questions and settings; `$TPL/template/` is what gets
rendered. A file is rendered through Jinja only when its name ends in `.jinja`; a name like
`{% if include_ci %}ci.yml{% endif %}.jinja` is only rendered when the question says so.

## 3. Port the change

For each app file in the change, find its source: `find $TPL/template -path '*<name>*'`. Then:

- **Port the change, not the file.** This app's copy has its own customisations; take only the hunks of this change and
  apply them to the template's version.
- **Put this app's values back into variables.** Anything that came from an answer (`project_name`, `database_name`,
  `auth_provider`, `time_zone`) becomes `{{ project_name }}` and friends, and the file gets `.jinja` if it did not have
  it. Code that only applies to one answer goes behind `{% if auth_provider == 'microsoft' %}`.
- **A new file** goes in `$TPL/template/` at the same path. If only some apps want it, gate it on a question (a new
  question in `copier.yml` with a default that keeps existing apps as they are).
- **Things an app owns after generation** (its `.env`, `app/app.config.ts`) are in `_skip_if_exists`: `copier update`
  never touches them, so a change there only reaches new apps. Say so in the PR.
- **A new migration**: give it the current timestamp. Apps that take the release later will already have newer
  migrations, so it will sort before them; say in the PR how apps take it.
- **The template's own docs** (`template/CLAUDE.md.jinja`, `README.md.jinja`) when the change alters how an app works.

## 4. Prove it

Render the template with this app's answers, before and after, and compare with this app:

```bash
yarn template render --from $TPL                         # after: prints a folder, say $AFTER
yarn template diff $AFTER <each file in the change>
```

Every hunk of the change must be gone from that diff: the rendered file now matches this app there. What remains is
this app's own customisation, which was there before (check with a render of the app's current release:
`yarn template render`, then the same diff). A new difference means the port is wrong or leaked app-specific values.

Then the template's full gate, which scaffolds a fresh app and runs lint, format, typecheck, tests and a production
build (several minutes; run it in the background):

```bash
cd $TPL && ./test.sh
```

Its smoke test serves the build on port 3000; if another dev server holds that port, the smoke test hits the wrong app.
Run it with a free port instead: `PORT=3999 ./test.sh`.

If the change is behind a question, also render with that answer flipped and typecheck the result.

## 5. Commit and open the PR

The template releases with release-please, so the commit message is a Conventional Commit:
`fix(template): <what>` or `feat(template): <what>` (`feat` for a new question or capability). Commit in `$TPL`, push the
branch, and open a PR on the template repo:

```
<what the change does, for every app>

From: <app repo>@<sha or PR link> — <one line on why it came up there>
Generalised: <what was app-specific and how it became a variable or a question; "nothing" if none>
Left in the app: <hunks not upstreamed, and why>
Reaches apps: on the next copier update / new apps only (_skip_if_exists) / behind <question>
Checks: render round trip clean for <files>; ./test.sh passed (lint, fmt, typecheck, tests, build)
```

Do not merge it yourself. Nothing changes in this app: when the release lands, `template-pull` brings it in, and those
hunks merge cleanly because they already match.

Clean up the worktree after the PR merges: `git -C <template repo> worktree remove $TPL`.
