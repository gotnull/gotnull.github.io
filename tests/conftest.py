import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "ghost"))


@pytest.fixture
def site(tmp_path, monkeypatch):
    """A temporary copy of the parts of the site the writer reads and writes:
    the posts, the ledger, the config and the prompts. The writer is pointed
    at it so a test never touches the real tree."""
    import ghost_writer as gw

    shutil.copytree(ROOT / "_posts", tmp_path / "_posts")
    (tmp_path / "_data").mkdir()
    shutil.copy(ROOT / "_data" / "ledger.yml", tmp_path / "_data" / "ledger.yml")
    shutil.copy(ROOT / "_config.yml", tmp_path / "_config.yml")
    shutil.copytree(ROOT / "ghost" / "templates", tmp_path / "ghost" / "templates")

    monkeypatch.setattr(gw, "ROOT", tmp_path)
    monkeypatch.setattr(gw, "POSTS", tmp_path / "_posts")
    monkeypatch.setattr(gw, "LEDGER", tmp_path / "_data" / "ledger.yml")
    monkeypatch.setattr(gw, "IMAGES", tmp_path / "assets" / "img" / "posts")
    monkeypatch.setattr(gw, "IMAGES_INDEX", tmp_path / "_data" / "images.yml")
    monkeypatch.setattr(gw, "TEMPLATES", tmp_path / "ghost" / "templates")
    monkeypatch.setattr(gw, "IMAGE_ACCESS", tmp_path / "ghost" / "image_access.json")
    monkeypatch.delenv("GITHUB_OUTPUT", raising=False)
    return tmp_path


def git_in(path, *args):
    subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *args], cwd=path,
                   check=True, capture_output=True)


@pytest.fixture
def game(tmp_path, monkeypatch):
    """A git repository holding a copy of the game, the ledger, the checker
    and the brief, with the improver pointed at it."""
    import game_improver as gi

    for rel in ("assets/game", "assets/audio", "_includes/game.html", "_data/game.json", "_data/ledger.yml",
                "ghost/game_check.js", "ghost/game_prompt.md", ".gitignore"):
        src, dst = ROOT / rel, tmp_path / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copytree(src, dst) if src.is_dir() else shutil.copy(src, dst)
    git_in(tmp_path, "init", "-q", "-b", "master")
    git_in(tmp_path, "add", "-A")
    git_in(tmp_path, "commit", "-q", "-m", "the game as it is")
    if (ROOT / "ghost" / "node_modules").exists():
        (tmp_path / "ghost" / "node_modules").symlink_to(ROOT / "ghost" / "node_modules")

    monkeypatch.setattr(gi, "ROOT", tmp_path)
    monkeypatch.setattr(gi, "LEDGER", tmp_path / "_data" / "ledger.yml")
    monkeypatch.setattr(gi, "META", tmp_path / "_data" / "game.json")
    monkeypatch.setattr(gi, "CHECK", tmp_path / "ghost" / "game_check.js")
    monkeypatch.setattr(gi, "PROMPT", tmp_path / "ghost" / "game_prompt.md")
    monkeypatch.setattr(gi, "RUN_DIR", tmp_path / "build" / "qa" / "game")
    for k in ("GITHUB_OUTPUT", "GITHUB_ACTIONS", "GITHUB_STEP_SUMMARY", "GAME_CHECK_URL"):
        monkeypatch.delenv(k, raising=False)
    return tmp_path
