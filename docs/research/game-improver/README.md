# Research: the autonomous game improver

Written 11th December 2026, when the Pong maintainer became a general game
maker run by Codex on the owner's Mac. Each section names the sources read
and the rule taken from them.

## Running Codex unattended

Sources: OpenAI, "Maintain Codex account auth in CI/CD (advanced)",
https://developers.openai.com/codex/auth/ci-cd-auth (redirects to
learn.chatgpt.com); the openai/codex-action README,
https://github.com/openai/codex-action.

- API keys are the recommended way to authenticate automation. Account
  (ChatGPT plan) sign-in in CI is an advanced exception, and the page says
  "Do not use this workflow for public or open-source repositories." This
  repository is public, so Codex on the owner's credits cannot run in
  GitHub Actions. It runs on the Mac, where it is already signed in.
- The official action takes only an API key or OIDC, no auth.json.
- `codex exec` options used: `--json` for events (the thread id comes from
  them), `-o` for the final message, `resume <id>` for a second turn with
  the checker's output, `-m` only when `GAME_CODEX_MODEL` is set, otherwise
  the owner's `~/.codex/config.toml` model.

## Sandboxing Codex

Sources: OpenAI, "Permissions", https://developers.openai.com/codex/permissions
(redirects to learn.chatgpt.com/docs/permissions); `codex sandbox --help`
and `--log-denials` on Codex CLI 0.163.0.

- Permission profiles can extend `:workspace` (writes to workspace roots and
  temp only), set `network.enabled`, and `allow_local_binding`. They are
  passed with `-c` so the owner's config file is not touched. Profiles do
  not compose with the older `sandbox_mode` settings; the owner's config has
  none.
- Tested: under `:workspace` a Node server cannot `listen` on 127.0.0.1
  (EPERM). With `network.enabled` and `allow_local_binding` it can.
- Tested: Chrome still will not launch inside the Seatbelt sandbox. The
  denials logged were mach lookups (launchservicesd, windowserver,
  notification centre, tccd) and sysctl reads. Rather than run Codex
  unsandboxed, the improver serves the check on 127.0.0.1 from outside the
  sandbox and `game_check.js` forwards to it when `GAME_CHECK_URL` is set.

## Rendering checks in headless Chrome

Sources: Chromium, "Using Chromium with SwiftShader",
https://chromium.googlesource.com/chromium/src/+/HEAD/docs/gpu/swiftshader.md;
Chromium blink-dev "Intent to Remove: SwiftShader Fallback",
https://groups.google.com/a/chromium.org/g/Blink-dev/c/yhFguWS_3pM; the
Puppeteer docs on element screenshots.

- Software WebGL needs `--use-gl=angle --use-angle=swiftshader-webgl
  --enable-unsafe-swiftshader`; without the last flag the automatic
  fallback is deprecated and logs a warning. Only for trusted content, which
  the program's own game is.
- Reading pixels back from a WebGL canvas can come back blank unless the
  context keeps its drawing buffer, so the check never reads the canvas. It
  takes element screenshots of the game area and compares them in the page,
  which works the same for 2D canvas, WebGL, SVG and DOM games.
- WebGPU is generally unavailable in this setup; the brief says so and asks
  for a WebGL fallback.

## three.js from a CDN

Sources: three.js forum, "Build/three.js deprecation?",
https://discourse.threejs.org/t/build-three-js-depreciation/53915; "CDN es6
module import requires importmap",
https://discourse.threejs.org/t/cdn-es6-module-import-requires-importmap-vanilla-js/68353;
"UMD-Version of three.js (V.161)",
https://discourse.threejs.org/t/umd-version-of-three-js-v-161/60912.

- `build/three.min.js` was deprecated from r150 and r160 is the last release
  with it. Current three.js is ES modules only, loaded through an import map
  that must come before the module script. So `_data/game.json` carries
  `module` and `importmap`, and the layout writes the import map before
  `main.js`.

## Model output limits (the API path this replaces)

Sources: OpenAI model pages, https://developers.openai.com/api/docs/models/gpt-4o
and https://developers.openai.com/api/docs/models/gpt-4.1.

- gpt-4o returns at most 16,384 tokens and gpt-4.1 at most 32,768. The old
  improver asked for every file in full inside one JSON reply, which capped
  how large a rewrite could be. Codex edits files in place, so that cap no
  longer applies.
