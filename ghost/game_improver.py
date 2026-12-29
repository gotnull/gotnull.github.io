#!/usr/bin/env python3
"""The program that makes the game at /game/ on 4511932.com.

It began as a Pong maintainer. Now the program decides what the game is:
each run, Codex (OpenAI's coding agent, signed in with the owner's ChatGPT
account) works in the repository with the brief in ghost/game_prompt.md and
may change anything in the files the game owns, or replace the game
outright. ghost/game_check.js then decides: a change that fails is thrown
away, a change that passes is committed, pushed and recorded in
_data/ledger.yml as a row of kind `game`.

The published game is checked first on every run. If it fails, the run
repairs it before anything else: Codex is asked to fix what the check
reports, and if it cannot, the newest version in git history that passes is
put back. If the check itself cannot run (Chrome does not start), that says
nothing about the game: the run ends and the game is left alone.

Two ways to run it:

    python3 ghost/game_improver.py            # on the Mac, from ghost/run_game_improver.sh
    python3 ghost/game_improver.py --guard    # in GitHub Actions: check, and restore from history if broken

    --dry-run   no Codex; a canned one-line change, nothing pushed
    --no-push   commit, but do not push
    --force     propose a change even if one was kept in the last 12 hours

Codex runs in its own sandbox, where Chrome cannot start, so this script
serves the check on 127.0.0.1 for the run and points GAME_CHECK_URL at it.
Codex gets the same output and screenshots as running the check itself.

It must run in a checkout with no uncommitted changes (the wrapper keeps a
dedicated worktree): anything Codex changes outside the game's files is
reverted, and a change that fails is discarded.
"""
from __future__ import annotations

import argparse
import http.server
import json
import os
import shutil
import subprocess
import sys
import threading
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import yaml

ROOT = Path(__file__).resolve().parents[1]
LEDGER = ROOT / "_data" / "ledger.yml"
META = ROOT / "_data" / "game.json"
CHECK = ROOT / "ghost" / "game_check.js"
PROMPT = ROOT / "ghost" / "game_prompt.md"
RUN_DIR = ROOT / "build" / "qa" / "game"
TZ = ZoneInfo("Australia/Melbourne")

GAME_URL = "/game/"
GAME_PATHS = ["assets/game", "_includes/game.html", "_data/game.json"]
AUTHOR = ("Lester Knight Chaykin", "lester@4511932.com")
MAX_ATTEMPTS = 2
MIN_HOURS_BETWEEN_CHANGES = 12
HISTORY_DEPTH = 40
CODEX_TIMEOUT = 60 * 60
COULD_NOT_RUN = 2  # game_check.js's exit status when Chrome would not start
# Before 11th December 2026 the game lived at these paths, with its libraries
# in _data/pong_libs.yml. restore() maps them so old versions can come back.
OLD_PATHS = {"assets/js/pong.js": "assets/game/main.js", "assets/css/pong.css": "assets/game/game.css",
             "_includes/pong_game_content.html": "_includes/game.html"}


def warn(message: str) -> None:
    """A warning that shows on the Actions run page as well as in the log."""
    print(message, flush=True)
    if os.getenv("GITHUB_ACTIONS"):
        print("::warning::" + message.replace("\n", " ")[:900])
    summary = os.getenv("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as fh:
            fh.write(message + "\n\n")


def git(*args: str, check: bool = False) -> str | None:
    proc = subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True)
    if check and proc.returncode != 0:
        raise RuntimeError(f"git {' '.join(args)} failed: {proc.stderr.strip()}")
    return proc.stdout if proc.returncode == 0 else None


class CannotCheck(Exception):
    """The check could not run, so nothing is known about the game."""


def check() -> tuple[bool, str]:
    """Run ghost/game_check.js on the files in the tree. Returns (passed, output).
    Raises CannotCheck if the check could not run."""
    node = shutil.which("node")
    if not node:
        raise CannotCheck("node is not installed")
    env = {k: v for k, v in os.environ.items() if k != "GAME_CHECK_URL"}
    proc = subprocess.run([node, str(CHECK), "--root", str(ROOT), "--shots", str(RUN_DIR)],
                          capture_output=True, text=True, timeout=600, env=env)
    output = (proc.stdout + proc.stderr).strip()
    if proc.returncode == COULD_NOT_RUN:
        raise CannotCheck(output)
    return proc.returncode == 0, output


def check_twice() -> tuple[bool, str]:
    """A slow machine is not a broken game: fail only if it fails twice."""
    try:
        ok, output = check()
    except CannotCheck:
        ok = False
    if not ok:
        ok, output = check()
    return ok, output


class CheckService:
    """The check on 127.0.0.1, for Codex's sandbox. Runs one check at a time."""

    def __init__(self):
        lock = threading.Lock()

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):  # noqa: N802 - the stdlib's name
                with lock:
                    try:
                        ok, output = check()
                        status = 200 if ok else 422
                    except CannotCheck as e:
                        status, output = 503, str(e)
                body = (output + "\n").encode("utf-8")
                self.send_response(status)
                self.send_header("Content-Type", "text/plain; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args):
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}/check"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *exc):
        self.server.shutdown()
        self.server.server_close()


def load_ledger() -> list[dict]:
    if not LEDGER.exists():
        return []
    return yaml.safe_load(LEDGER.read_text(encoding="utf-8")) or []


def save_ledger(entries: list[dict]) -> None:
    LEDGER.write_text(yaml.safe_dump(entries, sort_keys=False, allow_unicode=True, width=1000), encoding="utf-8")


def history(ledger: list[dict], n: int = 40) -> str:
    rows = [e for e in ledger if e.get("kind") == "game"]
    if not rows:
        return "(none yet)"
    return "\n".join(f"- {e['date']} ({e.get('title', '')}): {e.get('note', '')}" for e in rows[-n:])


def title() -> str:
    try:
        return str(json.loads(META.read_text(encoding="utf-8")).get("title") or "Game")
    except (OSError, ValueError):
        return "Game"


def brief(ledger: list[dict], mode: str) -> str:
    node = shutil.which("node") or "node"
    described = json.loads(subprocess.run([node, str(CHECK), "--describe"], capture_output=True,
                                          text=True, check=True).stdout)
    text = PROMPT.read_text(encoding="utf-8")
    for key, value in (("{hosts}", ", ".join(described["hosts"])), ("{limits}", described["limits"]),
                       ("{mode}", mode), ("{history}", history(ledger))):
        text = text.replace(key, value)
    return text


def changed_paths() -> list[str]:
    """Paths that differ from HEAD, tracked or not (ignored files excluded)."""
    out = git("status", "--porcelain", "--untracked-files=all") or ""
    paths = []
    for line in out.splitlines():
        p = line[3:]
        if " -> " in p:
            p = p.split(" -> ", 1)[1]
        paths.append(p.strip('"'))
    return paths


def owned(path: str) -> bool:
    return any(path == g or path.startswith(g + "/") for g in GAME_PATHS)


def revert_outside_game() -> list[str]:
    """Put back anything changed outside the game's files. Returns what was reverted."""
    stray = [p for p in changed_paths() if not owned(p)]
    for p in stray:
        if git("cat-file", "-e", f"HEAD:{p}") is not None:
            git("checkout", "HEAD", "--", p)
        else:
            target = ROOT / p
            if target.is_file() or target.is_symlink():
                target.unlink()
    return stray


def discard_game_changes() -> None:
    git("checkout", "HEAD", "--", *GAME_PATHS)
    git("clean", "-fdq", "--", *GAME_PATHS)


def game_changed() -> bool:
    return any(owned(p) for p in changed_paths())


def diff_stats() -> str:
    """What changed, by file kind, for the ledger: "js +40 -12, css +3 -1"."""
    git("add", "-A", "--intent-to-add", "--", *GAME_PATHS)
    out = git("diff", "--numstat", "HEAD", "--", *GAME_PATHS) or ""
    totals: dict[str, list[int]] = {}
    for line in out.splitlines():
        added, removed, path = line.split("\t", 2)
        kind = "markup" if path.endswith(".html") else Path(path).suffix.lstrip(".") or "file"
        if path == "_data/game.json":
            kind = "settings"
        t = totals.setdefault(kind, [0, 0])
        if added != "-":
            t[0] += int(added)
            t[1] += int(removed)
    return ", ".join(f"{k} +{a} -{r}" for k, (a, r) in totals.items())


def catalog_model(codex: str) -> str | None:
    """The first listed model in the signed-in account's Codex catalog.

    The model in ~/.codex/config.toml may not be one a ChatGPT account can use
    (on 11th December 2026 it was not), and catalogs change, so the account's
    own list decides. None leaves the choice to Codex."""
    proc = subprocess.run([codex, "debug", "models"], capture_output=True, text=True)
    try:
        data = json.loads(proc.stdout)
    except ValueError:
        return None
    models = data.get("models", []) if isinstance(data, dict) else data
    listed = [m for m in models if isinstance(m, dict) and m.get("visibility") == "list" and m.get("slug")]
    listed.sort(key=lambda m: m.get("priority", 1e9))
    return str(listed[0]["slug"]) if listed else None


class Agent:
    """Codex, run non-interactively in the repository."""

    def __init__(self, service_url: str):
        self.service_url = service_url
        self.thread_id: str | None = None

    def run(self, prompt: str) -> str | None:
        """One turn. Returns Codex's final message, or None if it did not finish."""
        codex = shutil.which("codex")
        if not codex:
            warn("codex is not installed, so no change was proposed")
            return None
        RUN_DIR.mkdir(parents=True, exist_ok=True)
        last = RUN_DIR / "codex-last-message.txt"
        last.unlink(missing_ok=True)
        # Writes only inside the repository and temp; network on so it can read
        # library docs and reach the check service on 127.0.0.1.
        profile = ["-c", 'default_permissions="game"',
                   "-c", 'permissions.game.extends=":workspace"',
                   "-c", "permissions.game.network.enabled=true",
                   "-c", "permissions.game.network.allow_local_binding=true"]
        chosen = os.getenv("GAME_CODEX_MODEL") or catalog_model(codex)
        model = ["-m", chosen] if chosen else []
        if self.thread_id:
            cmd = [codex, "exec", *profile, *model, "--json", "-o", str(last), "resume", self.thread_id, "-"]
        else:
            cmd = [codex, "exec", *profile, *model, "--cd", str(ROOT), "--json", "-o", str(last), "-"]
        env = dict(os.environ, GAME_CHECK_URL=self.service_url)
        log = RUN_DIR / "codex.jsonl"
        try:
            with open(log, "a", encoding="utf-8") as fh:
                proc = subprocess.run(cmd, cwd=ROOT, input=prompt, text=True, stdout=subprocess.PIPE,
                                      stderr=fh, timeout=CODEX_TIMEOUT, env=env)
                fh.write(proc.stdout)
        except subprocess.TimeoutExpired:
            warn(f"Codex did not finish within {CODEX_TIMEOUT // 60} minutes")
            return None
        for line in proc.stdout.splitlines():
            try:
                event = json.loads(line)
            except ValueError:
                continue
            tid = event.get("thread_id") or event.get("session_id")
            if tid and not self.thread_id:
                self.thread_id = str(tid)
        if proc.returncode != 0:
            tail = proc.stdout.strip().splitlines()[-3:]
            warn(f"Codex exited with status {proc.returncode}: {' | '.join(tail)[:600]}")
            return None
        return last.read_text(encoding="utf-8").strip() if last.exists() else ""


class DryAgent:
    """A canned change for --dry-run: one comment line added to main.js."""

    def run(self, prompt: str) -> str:
        main = ROOT / "assets" / "game" / "main.js"
        main.write_text(main.read_text(encoding="utf-8").rstrip("\n")
                        + "\n// Dry run of the improver: nothing in the game changed.\n", encoding="utf-8")
        return "Dry run. Added a comment line to the script and changed nothing else."


def attempt(agent, ledger: list[dict], mode: str) -> str | None:
    """Ask the agent for a change and check it. Returns the summary if kept, else None.
    On failure the tree is left as it was."""
    prompt = brief(ledger, mode)
    for n in range(1, MAX_ATTEMPTS + 1):
        summary = agent.run(prompt)
        stray = revert_outside_game()
        if stray:
            print(f"reverted changes outside the game: {', '.join(stray[:10])}")
        if summary is None:
            break
        if not game_changed():
            print(f"attempt {n}: no change to the game")
            break
        ok, output = check_twice()
        if ok:
            return " ".join(summary.split()) or "Changed the game."
        print(f"attempt {n}: rejected\n{output}")
        prompt = ("The checker, run outside your sandbox, rejected the game with this output. Fix it, "
                  "keeping your change, then end with your final message as before:\n" + output)
    discard_game_changes()
    return None


def restore() -> str | None:
    """Put back the newest version in history that passes. Returns the note, or None."""
    log = git("log", f"-n{HISTORY_DEPTH}", "--format=%H %cs", "--", *GAME_PATHS, *OLD_PATHS) or ""
    for line in log.splitlines():
        sha, day = line.split()
        if not write_version(sha):
            continue
        if not game_changed():
            continue
        ok, _ = check()
        if ok:
            d = datetime.strptime(day, "%Y-%m-%d")
            suffix = "th" if 10 <= d.day % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(d.day % 10, "th")
            return (f"The published game failed its own check and could not be repaired, so it went back "
                    f"to the version from {d.day}{suffix} {d:%B %Y} ({sha[:7]}).")
        print(f"history {sha[:7]} ({day}) also fails the check")
        discard_game_changes()
    discard_game_changes()
    return None


def write_version(sha: str) -> bool:
    """Write the game as it was at sha into the tree, in today's layout."""
    discard_game_changes()
    if git("cat-file", "-e", f"{sha}:assets/game/main.js") is not None:
        for g in GAME_PATHS:
            shutil.rmtree(ROOT / g, ignore_errors=True) if (ROOT / g).is_dir() else (ROOT / g).unlink(missing_ok=True)
        return git("checkout", sha, "--", *GAME_PATHS) is not None
    texts = {new: git("show", f"{sha}:{old}") for old, new in OLD_PATHS.items()}
    if any(v is None for v in texts.values()):
        return False
    shutil.rmtree(ROOT / "assets" / "game", ignore_errors=True)
    for new, text in texts.items():
        (ROOT / new).parent.mkdir(parents=True, exist_ok=True)
        (ROOT / new).write_text(text, encoding="utf-8")
    libs = yaml.safe_load(git("show", f"{sha}:_data/pong_libs.yml") or "") or {}
    catalog = yaml.safe_load(git("show", f"{sha}:_data/pong_library_catalog.yml") or "") or {}
    scripts = [catalog[n]["url"] for n in (libs.get("libs") or []) if n in catalog]
    META.write_text(json.dumps({"title": "Pong", "subtitle": "A game the program keeps improving",
                                "module": False, "scripts": scripts, "styles": [], "importmap": {}},
                               indent=2) + "\n", encoding="utf-8")
    return True


def changed_recently() -> bool:
    out = git("log", "-1", "--format=%ct", f"--author={AUTHOR[0]}", "--", *GAME_PATHS, *OLD_PATHS)
    if not out or not out.strip():
        return False
    return datetime.now().timestamp() - int(out.strip()) < MIN_HOURS_BETWEEN_CHANGES * 3600


def keep(ledger: list[dict], summary: str, today: datetime, push: bool) -> int:
    stats = diff_stats()
    entry = {"date": today.strftime("%Y-%m-%d"), "kind": "game", "url": GAME_URL, "title": title(),
             "before": "", "after": stats, "note": summary[:600]}
    ledger.append(entry)
    save_ledger(ledger)
    print(f"kept: {stats}\nnote: {entry['note']}", flush=True)
    git("add", "-A", "--", *GAME_PATHS, str(LEDGER.relative_to(ROOT)), check=True)
    git("-c", f"user.name={AUTHOR[0]}", "-c", f"user.email={AUTHOR[1]}", "commit", "-q", "-m",
        f"{entry['title']}, from the program", check=True)
    if not push:
        print("committed; not pushed (--no-push)")
        return 0
    for _ in range(3):
        if git("push", "-q", "origin", "HEAD:master") is not None:
            print("pushed")
            return 0
        git("pull", "-q", "--rebase", "origin", "master")
    warn("The change was kept and committed but could not be pushed")
    return 1


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--guard", action="store_true", help="only check; restore from history if broken")
    ap.add_argument("--dry-run", action="store_true", help="no Codex; canned change; not pushed")
    ap.add_argument("--no-push", action="store_true", help="commit but do not push")
    ap.add_argument("--force", action="store_true", help="propose a change even if one was kept in the last 12 hours")
    args = ap.parse_args()
    today = datetime.now(TZ)
    push = not (args.no_push or args.dry_run)

    if changed_paths():
        warn("The checkout has uncommitted changes; the improver needs a clean one. Nothing was done.")
        return 1
    try:
        return improve(args, today, push)
    except CannotCheck as e:
        discard_game_changes()
        warn(f"The check could not run, so the game was left as it is.\n{e}")
        return 1


def improve(args: argparse.Namespace, today: datetime, push: bool) -> int:
    ledger = load_ledger()

    ok, output = check_twice()
    if not ok:
        print(f"the published game fails its own check; repairing it\n{output}", flush=True)
        summary = None
        if not args.guard:
            agent = DryAgent() if args.dry_run else None
            with CheckService() as service:
                agent = agent or Agent(service.url)
                mode = ("\n## This run is a repair\n\nThe game as published fails the checker. Fix exactly "
                        "what it reports, keep everything else as it is, and say what was wrong in your "
                        f"final message. Checker output:\n\n```\n{output}\n```\n")
                summary = attempt(agent, ledger, mode)
        summary = summary or restore()
        if summary is None:
            warn("The published game fails its own check, it could not be repaired, and no version in "
                 f"history passes. A person has to look at it. Check output: {output}")
            return 1
        return keep(ledger, summary, today, push)

    if args.guard:
        print("the published game passes its check")
        return 0
    if changed_recently() and not (args.force or args.dry_run):
        print("the game passes its check and was changed in the last 12 hours; nothing to do this run")
        return 0

    with CheckService() as service:
        agent = DryAgent() if args.dry_run else Agent(service.url)
        summary = attempt(agent, ledger, "")
    if summary is None:
        print("no change kept; the game stays as it was")
        return 0
    return keep(ledger, summary, today, push)


if __name__ == "__main__":
    sys.exit(main())
