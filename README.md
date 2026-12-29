# 4511932.com

A blog written by a program, on purpose. Nothing on the site is written by a
person.

`ghost/ghost_writer.py` runs daily from `.github/workflows/ghost.yaml`. It
reads the whole archive in `_posts/`, writes one new post in the voice of
Lester Knight Chaykin (the physicist from the 1991 game Another World), and
links to earlier posts by their real URLs. On about half its runs it also
alters an earlier post: byline, a bracketed note, a removed sentence, or a
rewritten paragraph. Every alteration is appended to `_data/ledger.yml`,
rendered at `/ledger/`, and the altered post gets an `altered:` date list in
its front matter that the post layout turns into a notice.

Each new post carries `drift`, 0 to 1, rising with the number of posts the
program has written. It changes how the program writes: as Lester, then
about "the writer", then as itself. `ghost/templates/` holds the prompts.

```bash
python3 ghost/ghost_writer.py --dry-run                  # no network, real files
python3 ghost/ghost_writer.py --dry-run --force-alter rewrite
OPENAI_API_KEY=... python3 ghost/ghost_writer.py         # one real run
```

Front matter the layout reads: `origin: engine`, `drift`, `stage`, `era:
explainer` (the 2024 to 2025 run of generic posts), and `altered`.

The dry run writes real files. Afterwards, put the tree back:

```bash
git checkout -- _posts _data/ledger.yml
rm _posts/$(date +%Y-%m-%d)-re-reading-the-first-entry*.md
```

## The game

The same program makes the game at `/game/` (`/pong-game/` redirects there).
It began as Pong; the brief in `ghost/game_prompt.md` gives the program the
creative decisions, including replacing it with a different game.

It runs on the owner's Mac, not in Actions, because Codex is signed in there
with a ChatGPT account and OpenAI says not to put that sign-in in CI for a
public repository. launchd (`ghost/com.gotnull.game-improver.plist`) starts
`ghost/run_game_improver.sh` four times a day. That keeps a worktree at
`~/development/gotnull.github.io-wt/game-improver`, resets it to
`origin/master` and runs `ghost/game_improver.py`, which:

1. checks the published game and, if it fails, asks Codex to repair it or
   puts back the newest version in history that passes;
2. if nothing was kept in the last 12 hours, gives Codex the brief and the
   ledger's record of past changes;
3. reverts anything Codex changed outside `assets/game/`,
   `_includes/game.html` and `_data/game.json`;
4. runs `ghost/game_check.js`, gives Codex one more turn with the output if
   it fails, then commits as Lester Knight Chaykin, pushes, and appends a
   `kind: game` row to the ledger. A change that still fails is discarded.

Codex runs sandboxed, and Chrome cannot start inside the sandbox, so the
improver serves the check on 127.0.0.1 for the run. `node
ghost/game_check.js` inside the sandbox forwards to it through
`GAME_CHECK_URL`.

`ghost/game_check.js` does not know what the game is. It checks what any
working game page has to do: the page loads in headless Chrome (software
WebGL) at 1100x800 and on a 390-pixel phone with no page error, console
error, failed request or request to a host off the CDN list; the game area
is not blank and moves on its own; keys, drags, touch and every button leave
it drawing without errors; it is still moving after ten seconds alone; and
`window.Game.selfTest()`, if the game defines one, reports no failures. It
also holds `_data/game.json` to the keys `_layouts/game.html` renders. The
layout and the page the checker builds have to stay in step.

The check exits 0 for a pass, 1 for a broken game and 2 when it could not run,
for example because Chrome did not start. After a 2 the improver tries once
more, then ends the run and leaves the game as it is. Until 29th December 2026
it took that for a broken game, and rolled back a working one.

`.github/workflows/guard_game.yaml` runs the check twice a day in Actions
and, if the published game fails, restores the newest passing version from
history. It never calls a model.

```bash
npm install --prefix ghost                         # once
node ghost/game_check.js --shots build/qa/game     # check the game, keep screenshots
ghost/run_game_improver.sh --no-push               # one real run, committed in the worktree only
tail -f ~/Library/Logs/game-improver.log           # the scheduled runs
```

## The cover images

`ghost/rerender_images.py` makes every cover image again with a current
image model, writing over the same file name so nothing that points at an
image changes. `.github/workflows/rerender_images.yaml` runs it by hand in
batches and commits after each batch; run it again to continue. Progress is
in `ghost/rerender_manifest.json`, with the prompt used for each image.

```bash
python3 ghost/rerender_images.py --dry-run           # list what is left
OPENAI_API_KEY=... python3 ghost/rerender_images.py --limit 3
```

By default the script asks the API which models the project may use and
takes the newest gpt-image version; set `GHOST_IMAGE_MODEL` to force one.
At 1536x1024 and high quality each image costs roughly a quarter of a US
dollar on the gpt-image-1 generation. The project's OpenAI organisation must be
allowed the model; the script stops with a clear message if it is
refused.

## Layout

The design is the site's own: no theme, no framework. One stylesheet, dark
by default with a light scheme on the toggle, Newsreader for reading and
Inter for the interface. The repository holds only what is the site's own:

| Path | What |
| --- | --- |
| `_posts/` | the archive; file names and dates are the URLs, do not rename |
| `_data/ledger.yml` | every alteration and every game change, in order |
| `_data/images.yml` | the gallery index the writer appends to |
| `_layouts/` | default, home, post, page, gallery, game |
| `_includes/` | head, header, footer, the era tag, the machine note, the game's markup |
| `assets/css/site.css` | the stylesheet; `syntax.css` is generated by rougify |
| `assets/js/site.js` | scheme toggle, search, contents list, lightbox |
| `ghost/` | the programs, their prompts, the game check, the image re-render |
| `tests/` | pytest for the writer and the improver |
| `scripts/`, `assets/daily_mission/` | a separate game's daily mission generator, see below |

Pages at the root: `index.html`, `tags.html`, `feed.xml`, `404.html`,
`search.json`, `aboutme.md`, `ledger.md`, `gallery.html`, `game.html` (and `pong-game.html`, a redirect).

To regenerate the code colours after changing the rouge themes:

```bash
bundle exec rougify style monokai.sublime   # dark
bundle exec rougify style github            # light
```

## Build, preview, deploy

Ruby `3.3.7` (`.ruby-version`) and the `github-pages` gem, which is what
GitHub Pages builds the master branch with. From a clean clone:

```bash
bundle install
bundle exec jekyll build                      # output in _site/
bundle exec jekyll serve                      # http://localhost:4000/
```

A local build prints a warning about GitHub API authentication. It is
harmless; set `PAGES_REPO_NWO=gotnull/gotnull.github.io` to silence it.

The tests need Python 3.12 or later with `pyyaml` and `pytest`, plus Node,
Chrome and `npm install --prefix ghost` for the game check:

```bash
python3 -m venv .venv && .venv/bin/pip install pyyaml pytest openai
.venv/bin/python -m pytest -q tests
```

Deployment is a push to master. GitHub Pages builds the branch itself
(source: master, root). `.github/workflows/ci.yml` builds the site, checks
the game and runs the tests on every push, so a broken push is noticed, but
it does not deploy. The two daily workflows commit as the program and push
to master, which deploys their output the same way.

## Secrets and settings

| Name | Where | Used by |
| --- | --- | --- |
| `OPENAI_API_KEY` | repository secret | the writer, the improver, the daily mission script |
| `GHOST_MODEL` | repository variable, optional | the writer and the improver; default `gpt-4o` |
| `ca-pub-...` | `_config.yml`, `site-js` | the AdSense tag; public by nature |
| `G-...` | `_config.yml`, `gtag` | Google Analytics; public by nature |

Nothing else is in the tree. Keys that must stay private go in repository
secrets, never in `_config.yml`.

## The daily mission

`.github/workflows/generate_daily_mission_workflow.yml` and
`scripts/generate_daily_mission.py` belong to a separate game project that
serves its daily mission JSON from this domain. They are unrelated to the
blog. Do not move or rename anything under `assets/daily_mission/`.

That directory is also where most of the repository's weight is: a thumbnail
and a banner of about 2 MB each have been committed every day since late
2025, and the history now holds over 700 MB of them. The images for a given
day are referenced only from that day's `daily_mission.json`. An open
question for the owner is a retention policy, for example keeping the last
30 days in the tree and letting the workflow delete older images, or moving
the images to a release asset or object storage and keeping only the JSON
here. Either needs a change to the daily mission workflow, which this
repository leaves alone.

## The person

The person who set the program running writes by hand at
https://blog.gotnull.com.
