#!/usr/bin/env node
// The mechanical half of moving changes between this app and the copier
// template it was generated from. The judgement half is in the template-pull
// and template-push skills (.claude/skills/), which call these commands.
//
//   yarn template status               this app's template version, the latest
//                                      release, and the releases in between
//   yarn template pull [--vcs-ref X]   copier update (latest release, or X), then
//                                      list what needs attention: conflicted
//                                      files, .rej hunks, everything it changed
//   yarn template check                no conflict markers or .rej files left
//                                      (exits 1 if there are)
//   yarn template render [--vcs-ref X | --from DIR]
//                                      render the template with this app's
//                                      answers into a temp folder and print it;
//                                      --from renders a template working tree,
//                                      uncommitted edits included
//   yarn template diff <rendered> [path ...]
//                                      diff this app's files against a render
//   yarn template checkout [branch]    a template checkout to change, as a git
//                                      worktree on a new branch from the
//                                      template's main; prints its path
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";

const app = process.cwd();
const [command, ...args] = process.argv.slice(2);

function fail(message) {
  console.error(message);
  process.exit(1);
}
function sh(cmd, a, opts = {}) {
  return execFileSync(cmd, a, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...opts,
  }).trim();
}
function run(cmd, a, opts = {}) {
  const r = spawnSync(cmd, a, { stdio: "inherit", ...opts });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
function flag(name) {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
}

/** .copier-answers.yml: flat `key: value` lines, so no YAML parser is needed. */
function answers() {
  const file = join(app, ".copier-answers.yml");
  if (!existsSync(file)) fail("No .copier-answers.yml here. Run this from the app's root.");
  const out = {};
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = /^([\w]+):\s*(.*)$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return out;
}

/** The template's releases (vX.Y.Z tags), oldest first. */
function releases(source) {
  const tags = sh("git", [
    "ls-remote",
    "--tags",
    "--refs",
    source.replace(/^gh:/, "https://github.com/"),
  ])
    .split("\n")
    .map((l) => l.split("refs/tags/")[1])
    .filter((t) => /^v\d+\.\d+\.\d+$/.test(t ?? ""));
  const key = (t) => t.slice(1).split(".").map(Number);
  return tags.sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  });
}

/** Files with copier's conflict markers, outside vendored folders. */
function conflicted() {
  const r = spawnSync(
    "git",
    [
      "grep",
      "-l",
      "-E",
      "^(<<<<<<< before updating|>>>>>>> after updating)",
      "--",
      ".",
      ":!.yarn",
      ":!node_modules",
    ],
    { cwd: app, encoding: "utf8" },
  );
  // Untracked files copier added can carry markers too.
  const untracked = sh("git", ["ls-files", "--others", "--exclude-standard"], { cwd: app })
    .split("\n")
    .filter(
      (f) =>
        f &&
        existsSync(join(app, f)) &&
        /^<{7} before updating$/m.test(readFileSync(join(app, f), "utf8")),
    );
  return [...new Set([...r.stdout.split("\n").filter(Boolean), ...untracked])];
}
function rejects() {
  return sh("git", ["ls-files", "--others", "--exclude-standard"], { cwd: app })
    .split("\n")
    .filter((f) => f.endsWith(".rej"));
}

switch (command) {
  case "status": {
    const a = answers();
    const all = releases(a._src_path);
    // _commit is a release tag, or `vX.Y.Z-N-g<sha>` for an app generated
    // from a commit past vX.Y.Z.
    const base = /^v\d+\.\d+\.\d+/.exec(a._commit)?.[0];
    const newer = all.slice(all.indexOf(base) + 1);
    console.log(`source:  ${a._src_path}`);
    console.log(`this app: ${a._commit}`);
    console.log(`latest:   ${all.at(-1)}`);
    console.log(newer.length ? `to take:  ${newer.join(" ")}` : "up to date");
    break;
  }
  case "pull": {
    if (sh("git", ["status", "--porcelain"], { cwd: app }))
      fail("Commit or stash first (untracked files count): copier update needs a clean tree.");
    const before = answers()._commit;
    const ref = flag("--vcs-ref");
    run(
      "uvx",
      [
        "copier",
        "update",
        "--trust",
        "--defaults",
        "--skip-tasks",
        ...(ref ? ["--vcs-ref", ref] : []),
      ],
      { cwd: app },
    );
    const after = answers()._commit;
    console.log(`\ntemplate: ${before} → ${after}`);
    const c = conflicted();
    const r = rejects();
    console.log(c.length ? `\nconflict markers:\n  ${c.join("\n  ")}` : "\nconflict markers: none");
    console.log(r.length ? `\n.rej hunks:\n  ${r.join("\n  ")}` : "\n.rej hunks: none");
    console.log(
      `\nchanged (review every one, conflicted or not):\n${sh("git", ["status", "--short"], { cwd: app })}`,
    );
    break;
  }
  case "check": {
    const c = conflicted();
    const r = rejects();
    if (c.length || r.length) fail(`Left to resolve:\n  ${[...c, ...r].join("\n  ")}`);
    console.log("No conflict markers or .rej files.");
    break;
  }
  case "render": {
    const a = answers();
    const from = flag("--from");
    let source = from ? resolve(from) : a._src_path;
    let ref = flag("--vcs-ref") ?? (from ? undefined : a._commit);
    if (from) {
      // copier renders a git source at a ref; copy the working tree without
      // .git so uncommitted edits are rendered as they are.
      const copy = mkdtempSync(join(tmpdir(), "template-src-"));
      cpSync(source, copy, {
        recursive: true,
        filter: (p) => !/\/(\.git|node_modules)(\/|$)/.test(p.slice(source.length)),
      });
      source = copy;
      ref = undefined;
    }
    const out = mkdtempSync(join(tmpdir(), "template-render-"));
    const data = Object.entries(a)
      .filter(([k]) => !k.startsWith("_"))
      .flatMap(([k, v]) => ["--data", `${k}=${v}`]);
    run(
      "uvx",
      [
        "copier",
        "copy",
        "--trust",
        "--defaults",
        "--skip-tasks",
        "--quiet",
        ...(ref ? ["--vcs-ref", ref] : []),
        ...data,
        source,
        out,
      ],
      { stdio: ["ignore", "ignore", "inherit"] },
    );
    console.log(out);
    break;
  }
  case "diff": {
    const [rendered, ...paths] = args;
    if (!rendered) fail("Usage: yarn template diff <rendered> [path ...]");
    // Default: every file the template renders, against this app's copy.
    const files = paths.length
      ? paths
      : readdirSync(rendered, { recursive: true, withFileTypes: true })
          .filter((e) => e.isFile())
          .map((e) => join(e.parentPath, e.name).slice(rendered.length + 1))
          .filter((f) => !f.startsWith(".git/") && f !== ".copier-answers.yml");
    let differs = 0;
    for (const f of files) {
      const r = spawnSync("git", ["diff", "--no-index", "--", join(rendered, f), join(app, f)], {
        encoding: "utf8",
      });
      if (r.status !== 0) {
        differs++;
        process.stdout.write(
          r.stdout
            .replaceAll(`a${rendered}/`, "template/")
            .replaceAll(`b${app}/`, "app/")
            .replaceAll(`${rendered}/`, "template/")
            .replaceAll(`${app}/`, "app/"),
        );
      }
    }
    console.log(`\n${differs} of ${files.length} file(s) differ.`);
    break;
  }
  case "checkout": {
    const a = answers();
    const branch = args[0] ?? `contrib/${new Date().toISOString().slice(0, 10)}`;
    // A local checkout of the template: the answers' source when it is a
    // folder, else TEMPLATE_DIR, else ~/Projects/<repo>; failing all, a clone.
    let repo = existsSync(a._src_path) ? a._src_path : process.env.TEMPLATE_DIR;
    if (!repo) {
      const name = a._src_path
        .replace(/\.git$/, "")
        .split("/")
        .at(-1);
      const guess = join(homedir(), "Projects", name);
      repo = existsSync(join(guess, ".git")) ? guess : undefined;
    }
    if (!repo) {
      repo = mkdtempSync(join(tmpdir(), "template-clone-"));
      run("git", ["clone", "-q", a._src_path.replace(/^gh:/, "https://github.com/"), repo]);
    }
    spawnSync("git", ["-C", repo, "fetch", "-q", "origin"], { stdio: "inherit" });
    const base =
      spawnSync("git", ["-C", repo, "rev-parse", "--verify", "-q", "origin/main"]).status === 0
        ? "origin/main"
        : "main";
    const worktree = join(tmpdir(), `template-${branch.replaceAll("/", "-")}`);
    if (existsSync(worktree)) rmSync(worktree, { recursive: true });
    run("git", ["-C", repo, "worktree", "add", "-q", "-b", branch, worktree, base]);
    console.log(worktree);
    break;
  }
  default:
    console.log(
      readFileSync(new URL(import.meta.url), "utf8")
        .split("\n")
        .slice(1)
        .filter((l, i, all) => all.slice(0, i + 1).every((x) => x.startsWith("//")))
        .map((l) => l.replace(/^\/\/ ?/, ""))
        .join("\n"),
    );
    process.exit(command ? 1 : 0);
}
