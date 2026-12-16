# CLAUDE.md: the Userscripts monorepo

One public repo (`OmiChrome/Userscripts`) holds every userscript the owner writes. Each script is published to
**Greasy Fork** and **ScriptCat** and installable straight from GitHub. Only a **GitHub release** ships to users;
pushes to `main` never do.

## Layout

```
README.md                    repo landing page: one table row per script
CLAUDE.md                    this file
.github/workflows/release.yml  on "release published": node --check all scripts, move `release` branch to the tag
<script-name>/               one folder per script, kebab-case, same as the file name
  <script-name>.user.js      the script (single file, no build)
  README.md                  human docs: short and visual
  CLAUDE.md                  script-specific agent notes (read it before editing that script)
  LICENSE, assets/, docs/, scripts/
```

## Branches and how publishing works

| Branch / event | Who reads it | Effect |
|---|---|---|
| `main` | Development only | Push freely. Nothing reaches users. |
| `release` | ScriptCat sync URLs, README **Install** buttons | Moved by the Release workflow only. Never push to it by hand. |
| Release **published** | Greasy Fork webhook (release events only) | Greasy Fork reads every synced script at the release tag. |
| Push to `release` (by the workflow) | ScriptCat webhook (create, push, release) | ScriptCat re-reads its sync URLs on `release`. |

Sync URLs per platform (replace `<s>` with the script folder name):

| Platform | Sync URL | Sync mode |
|---|---|---|
| Greasy Fork | `https://raw.githubusercontent.com/OmiChrome/Userscripts/main/<s>/<s>.user.js` | Manual + webhook. **Never Automatic**: it would publish `main` daily. Greasy Fork's release handler matches the default-branch URL and reads the file at the tag ([source](https://github.com/greasyfork-org/greasyfork/blob/main/lib/github.rb)). |
| ScriptCat | `https://raw.githubusercontent.com/OmiChrome/Userscripts/release/<s>/<s>.user.js` | **Auto Sync** (periodic + webhook) is safe because `release` only moves on a release. ScriptCat also reacts to pushes, so it must never point at `main`. |
| GitHub install | same as ScriptCat | Managers check this URL for updates. |

Webhooks (repo Settings → Webhooks): ScriptCat `https://scriptcat.org/api/v2/webhook/224365` (create, push,
release); Greasy Fork `https://api.greasyfork.org/en/users/843709-omi/webhook` (release). Check deliveries with
`gh api repos/OmiChrome/Userscripts/hooks/<id>/deliveries`.

**A release publishes every script as it is at that commit**, not just the one named in the release. Before
releasing, make sure every script on `main` is in a shippable state (or that its `@version` didn't change: both
platforms skip unchanged code).

## Published scripts

| Script | Greasy Fork | ScriptCat |
|---|---|---|
| github-repo-size | [611094](https://greasyfork.org/en/scripts/611094-github-repo-size) | [9665](https://scriptcat.org/en/script-show-page/9665) |

Both stores sync the description from `<s>/docs/greasyfork.md` (Greasy Fork: `main` URL, read at the tag; ScriptCat:
`release` URL). Images in it must be absolute `release`-branch raw URLs.

## Releasing a script

1. Bump `@version` in the script (managers only update when it goes up). `node --check` it.
2. Test in the browser (see the script's CLAUDE.md; `sctl install` needs the owner's approval in the browser).
3. Commit and push to `main`.
4. `gh release create <s>-v<version> --target main --title "<Script Name> <version>" --notes "<what changed>"`.
   The title and notes become the changelog on Greasy Fork.
5. Check: the Release workflow passed (`gh run list --workflow release.yml`), both webhooks answered 200, and the new
   version shows on Greasy Fork and ScriptCat.

## Adding a new script

1. Create `<s>/<s>.user.js` with `@name`, `@namespace https://github.com/OmiChrome/Userscripts`, `@version`,
   `@description`, `@author OmiChrome`, `@license MIT`, `@homepageURL`, `@supportURL`, `@icon`. No `@updateURL` /
   `@downloadURL` (Greasy Fork rule; managers use the install URL).
2. Add `<s>/README.md`, `<s>/CLAUDE.md`, `<s>/LICENSE`, and a row in the root README.
3. Release it once (above) so `release` contains it.
4. Greasy Fork: <https://greasyfork.org/en/import>, paste the **main** raw URL, choose **Manual**.
   ScriptCat: Publish Script, import with the **release** raw URL. Both need the owner's logged-in browser.
5. Add the Greasy Fork / ScriptCat links to the script's README.

## Rules

- Never `git checkout <file>` to undo one change; it reverts all uncommitted edits. Commit small and often.
- Don't change a published script's `@name` or `@namespace`: managers treat it as a different script.
- No tracking, no minified code, no remote code loading (Greasy Fork rules).
- Store pages through `sctl`: on scriptcat.org, focusing a text field makes an autofill extension inject a
  `chrome-extension://` frame and every command fails with `PAGE_NOT_AUTOMATABLE`. Reopen the tab and set values
  with `eval` (native value setter + `input` event) instead of `fill`. The ScriptCat manage page's log tab detaches
  the debugger.
- Publishing, deleting, or changing webhooks/settings on Greasy Fork, ScriptCat or GitHub is outward-facing: only
  when the owner asked for it.
