# CLAUDE.md: notes for agents working on github-repo-size

Read the root `../CLAUDE.md` first (monorepo, release branch, publishing). Single-file userscript; no build, no dependencies. Human docs: `README.md` (short, visual) and
`docs/how-it-works.md` (details). Release steps: `docs/publishing.md`.

## Layout

| Path | What |
|---|---|
| `github-repo-size.user.js` | The script. Numbered sections (`// 1. Constants` … `// 13. Initialization`). |
| `assets/` | README images. Regenerate with `scripts/capture_screenshots.py`; don't hand-edit. |
| `scripts/capture_screenshots.py` | Drives the real browser via `sctl`, writes `assets/*.png` + `demo.gif`. |
| `docs/` | Human-facing detail docs. |

## Rules

- **Bump `@version`** on every change you install or ship; managers only update on a higher version.
- **`node --check github-repo-size.user.js`** after every edit.
- **Never `git checkout <file>` to undo one change.** It reverts every uncommitted edit in the file. Commit small
  and often, and undo with a targeted edit.
- Keep `@name` and `@namespace` unchanged: ScriptCat/Tampermonkey identify a script by them, and changing either
  installs a second copy.
- User-facing text follows GitHub's UI voice: short, sentence case, "repository", second person, no jargon.
  Explanations go in tooltips (`setTip(el, text, align)`, align `center|end|west|north`), not on screen.
- Match GitHub: Primer CSS variables with fallbacks, octicons copied from github.com (`OCTICON_PATHS`).
- No tracking, no new `@connect` hosts without a reason in `docs/how-it-works.md` (Greasy Fork rules).

## Behaviour worth knowing

- Data order: GitHub REST API (unauthenticated) → Shields.io fallback on retryable errors. Private repos:
  `fetchRepoSizeFromSession` scrapes `github.com/settings/repositories` (owner/direct-collaborator repos only).
- Token support is commented out, marked `[token disabled]`. Keep the markers if you touch those blocks.
- GitHub reports `size: 0` for a few minutes after a push. `kib === 0` shows `~<latest commit>` / `Size pending` /
  `Empty` (tree 409) and is re-checked after `ZERO_SIZE_RECHECK_MS`. The tree fetch then uses a cache-busting
  query param because GitHub sends `max-age=60` and the browser replays a stale 409.
- Breakdown (`fetchTreeBreakdown`) costs 1 API request, is cached with the repo entry, and auto-loads only under
  `BREAKDOWN_AUTO_MAX_KIB` (3 GB).
- Unauthenticated quota is 60/hr per IP. Check before heavy testing: `curl -s https://api.github.com/rate_limit | jq .resources.core`.

## Testing in the user's browser (sctl)

Load the `sctl` skill first. Installed ScriptCat UUID changes if the name/namespace change; look it up with
`sctl get -o json | jq '.scripts[] | select(.name=="GitHub Repo Size")'`.

```sh
sctl install ./github-repo-size.user.js          # user must approve in the browser; tell them
TAB=$(sctl tabs open https://github.com/react/react --background -o json | jq .tabId)
sctl page wait --selector '.gh-repo-size-badge:not(.is-loading)' --timeout 30s --tab $TAB
sctl page eval 'document.querySelector(".gh-repo-size-badge").dataset.ghrsTip' --tab $TAB
sctl page click --selector '.gh-repo-size-badge' --tab $TAB
sctl page eval 'document.querySelector(".gh-repo-size-popover").innerText' --tab $TAB
sctl tabs close $TAB
```

- Hover/screenshot need a rendering tab: pass `--activate` once. `PAGE_HIDDEN` even with `--activate` means the
  browser window is minimized; ask the user, don't restore it yourself.
- Clicking the copy button writes to the user's real clipboard; say so.
- Useful test repos: `react/react` (normal), `torvalds/linux` (6 GB, partial tree, Scan button), one of the user's
  private repos. For the zero-size path you need a fresh throwaway repo; the user's `gh` token lacks
  `delete_repo`, so ask them to delete it afterwards.
