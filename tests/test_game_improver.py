"""The game improver and its checker, run against a temporary git repository
holding a copy of the game. Needs node and puppeteer-core for game_check.js."""
import json
import shutil
import subprocess
import sys

import pytest
import yaml

import game_improver as gi
from conftest import git_in

pytestmark = pytest.mark.skipif(shutil.which("node") is None or not (gi.ROOT / "ghost" / "node_modules").exists(),
                                reason="node and puppeteer-core (npm install --prefix ghost) are required")


def run(monkeypatch, *args):
    monkeypatch.setattr(sys, "argv", ["game_improver.py", "--no-push", *args])
    return gi.main()


def agent_doing(change):
    """An Agent stand-in that calls change(root) and answers with a summary."""
    class Fake:
        calls = []

        def __init__(self, service_url):
            self.service_url = service_url

        def run(self, prompt):
            Fake.calls.append(prompt)
            return change(gi.ROOT)
    return Fake


def head_message(root):
    return subprocess.run(["git", "log", "-1", "--format=%an|%s"], cwd=root, capture_output=True, text=True).stdout.strip()


def test_current_game_passes_its_check(game):
    ok, output = gi.check()
    assert ok, output


def test_dry_run_keeps_a_passing_change_commits_it_and_records_it(game, monkeypatch):
    before = len(yaml.safe_load(gi.LEDGER.read_text()))
    name = json.loads(gi.META.read_text())["title"]
    assert run(monkeypatch, "--dry-run") == 0
    ledger = yaml.safe_load(gi.LEDGER.read_text())
    assert len(ledger) == before + 1
    entry = ledger[-1]
    assert (entry["kind"], entry["url"], entry["title"]) == ("game", "/game/", name)
    assert entry["after"] == "js +1 -0"
    assert head_message(game) == f"Lester Knight Chaykin|{name}, from the program"
    assert gi.changed_paths() == []


def test_a_change_that_fails_the_check_is_thrown_away(game, monkeypatch):
    def breaks(root):
        (root / "assets/game/main.js").write_text("var x = ;\n")
        return "Broke it."
    monkeypatch.setattr(gi, "Agent", agent_doing(breaks))
    ledger_before = gi.LEDGER.read_text()
    assert run(monkeypatch, "--force") == 0
    assert gi.changed_paths() == []
    assert gi.LEDGER.read_text() == ledger_before
    assert len(gi.Agent.calls) == 2  # the second turn was told what failed
    assert "rejected the game" in gi.Agent.calls[1]


def test_changes_outside_the_game_are_reverted_and_the_game_change_kept(game, monkeypatch):
    def wanders(root):
        (root / "ghost/game_check.js").write_text("process.exit(0)\n")
        (root / "stray.txt").write_text("hello\n")
        (root / "_data/game.json").write_text(json.dumps({"title": "Drift", "module": False}) + "\n")
        return "Renamed the game Drift."
    monkeypatch.setattr(gi, "Agent", agent_doing(wanders))
    assert run(monkeypatch, "--force") == 0
    assert not (game / "stray.txt").exists()
    assert (game / "ghost/game_check.js").read_text() != "process.exit(0)\n"
    assert yaml.safe_load(gi.LEDGER.read_text())[-1]["title"] == "Drift"
    assert head_message(game) == "Lester Knight Chaykin|Drift, from the program"


def test_the_checker_rejects_an_em_dash_and_an_unknown_host(game):
    html = game / "_includes/game.html"
    html.write_text(html.read_text() + "<p>Ready \u2014 go</p>\n")
    (game / "_data/game.json").write_text(json.dumps({"title": "Any", "scripts": ["https://evil.example/x.js"]}))
    ok, output = gi.check()
    assert not ok
    assert "em dash" in output and "evil.example is not an allowed host" in output


def test_a_blank_game_is_rejected(game):
    (game / "assets/game/main.js").write_text("window.x = 1;\n")
    (game / "_includes/game.html").write_text('<div style="width:600px;height:300px"></div>\n')
    ok, output = gi.check()
    assert not ok and "blank" in output


def test_a_broken_game_is_repaired_by_the_agent(game, monkeypatch):
    good = (game / "assets/game/main.js").read_text()
    (game / "assets/game/main.js").write_text("this is not javascript (\n")
    git_in(game, "commit", "-qam", "a game that does not work")

    def fixes(root):
        (root / "assets/game/main.js").write_text(good)
        return "Put the script back together."
    monkeypatch.setattr(gi, "Agent", agent_doing(fixes))
    assert run(monkeypatch) == 0
    assert (game / "assets/game/main.js").read_text() == good
    assert "This run is a repair" in gi.Agent.calls[0]
    assert yaml.safe_load(gi.LEDGER.read_text())[-1]["note"] == "Put the script back together."


def test_a_broken_game_the_agent_cannot_fix_is_restored_from_history(game, monkeypatch):
    good = (game / "assets/game/main.js").read_text()
    (game / "assets/game/main.js").write_text("this is not javascript (\n")
    git_in(game, "commit", "-qam", "a game that does not work")
    monkeypatch.setattr(gi, "Agent", agent_doing(lambda root: None))
    assert run(monkeypatch) == 0
    assert (game / "assets/game/main.js").read_text() == good
    assert "went back to the version from" in yaml.safe_load(gi.LEDGER.read_text())[-1]["note"]


def test_the_guard_restores_an_old_layout_version_without_asking_a_model(game, monkeypatch):
    # History holds only the game as it was before the move to assets/game.
    good = (game / "assets/game/main.js").read_text()
    git_in(game, "mv", "assets/game/main.js", "pong.js")
    for old, new in gi.OLD_PATHS.items():
        (game / old).parent.mkdir(parents=True, exist_ok=True)
        if new == "assets/game/main.js":
            git_in(game, "mv", "pong.js", old)
        else:
            git_in(game, "mv", new, old)
    git_in(game, "rm", "-q", "_data/game.json")
    (game / "_data/pong_libs.yml").write_text("libs: []\n")
    git_in(game, "add", "-A")
    git_in(game, "commit", "-qm", "the old layout")
    (game / "assets/game").mkdir(parents=True, exist_ok=True)
    (game / "assets/game/main.js").write_text("this is not javascript (\n")
    (game / "_includes/game.html").write_text("<p>broken</p>\n")
    (game / "_data/game.json").write_text(json.dumps({"title": "Broken"}) + "\n")
    git_in(game, "add", "-A")
    git_in(game, "commit", "-qm", "the new layout, broken")

    monkeypatch.setattr(gi, "Agent", None)  # the guard must never reach for one
    assert run(monkeypatch, "--guard") == 0
    assert (game / "assets/game/main.js").read_text() == good
    # Old-layout versions were all Pong, and come back under that name.
    assert json.loads((game / "_data/game.json").read_text())["title"] == "Pong"


def test_a_broken_game_nothing_can_fix_fails_loudly_and_is_left_alone(game, monkeypatch):
    (game / "assets/game/main.js").write_text("this is not javascript (\n")
    git_in(game, "commit", "-qam", "the only version, broken")
    monkeypatch.setattr(gi, "HISTORY_DEPTH", 1)
    assert run(monkeypatch, "--guard") == 1
    assert (game / "assets/game/main.js").read_text() == "this is not javascript (\n"


def test_an_unclean_checkout_is_refused(game, monkeypatch):
    (game / "assets/game/main.js").write_text("// edited by a person\n", encoding="utf-8")
    assert run(monkeypatch, "--dry-run") == 1


def chrome_that_never_starts(game, monkeypatch):
    fake = game.parent / f"{game.name}-chrome"
    fake.write_text("#!/bin/sh\nexit 1\n")
    fake.chmod(0o755)
    monkeypatch.setenv("CHROME_PATH", str(fake))


@pytest.mark.parametrize("args", [(), ("--guard",), ("--force",)])
def test_a_check_that_cannot_run_leaves_the_game_alone(game, monkeypatch, args):
    # An older version in history that a mistaken restore would put back.
    main = game / "assets/game/main.js"
    main.write_text(main.read_text() + "// newer\n")
    git_in(game, "commit", "-qam", "a newer version")
    published, ledger = main.read_text(), gi.LEDGER.read_text()
    chrome_that_never_starts(game, monkeypatch)
    monkeypatch.setattr(gi, "Agent", None)  # nothing to repair, so nothing to ask
    assert run(monkeypatch, *args) == 1
    assert (main.read_text(), gi.LEDGER.read_text()) == (published, ledger)
    assert head_message(game) == "t|a newer version"
    assert gi.changed_paths() == []


def test_a_change_that_cannot_be_checked_is_not_kept(game, monkeypatch):
    def changes(root):
        main = root / "assets/game/main.js"
        main.write_text(main.read_text() + "// changed\n")
        chrome_that_never_starts(game, monkeypatch)
        return "Changed it."
    monkeypatch.setattr(gi, "Agent", agent_doing(changes))
    assert run(monkeypatch, "--force") == 1
    assert gi.changed_paths() == []
    assert head_message(game) == "t|the game as it is"


def test_one_failed_start_is_tried_again(monkeypatch):
    answers = [gi.CannotCheck("Chrome did not start"), (True, "game check: PASS")]

    def check():
        answer = answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer
    monkeypatch.setattr(gi, "check", check)
    assert gi.check_twice() == (True, "game check: PASS")


def test_the_check_service_tells_could_not_run_from_broken(game, monkeypatch):
    chrome_that_never_starts(game, monkeypatch)
    with gi.CheckService() as service:
        proc = subprocess.run(["node", str(gi.CHECK)], capture_output=True, text=True,
                              env={**gi.os.environ, "GAME_CHECK_URL": service.url})
    assert proc.returncode == gi.COULD_NOT_RUN
    assert "COULD NOT RUN" in proc.stdout
