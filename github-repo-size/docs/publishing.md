# Publishing

How this script reaches users. The repo-wide flow (branches, webhooks, adding scripts) is in the
[root CLAUDE.md](../../CLAUDE.md); this page is the checklist for this script.

**Only a GitHub release publishes.** Pushing to `main` changes nothing for users.

```mermaid
flowchart LR
  A[Push to main] -->|nothing happens| X(( ))
  B[Publish GitHub release] --> C[Greasy Fork webhook<br>reads script at the tag]
  B --> D[Release workflow<br>moves the release branch]
  D --> E[ScriptCat webhook<br>reads release branch]
  D --> F[GitHub Install button<br>reads release branch]
```

| Where | Install link | Syncs from |
|---|---|---|
| GitHub | [release branch raw file](https://raw.githubusercontent.com/OmiChrome/Userscripts/release/github-repo-size/github-repo-size.user.js) | `release` branch |
| Greasy Fork | [greasyfork.org/scripts/611094](https://greasyfork.org/en/scripts/611094-github-repo-size) | `main` raw URL, Manual sync + release webhook |
| ScriptCat | [scriptcat.org/script-show-page/9665](https://scriptcat.org/en/script-show-page/9665) | `release` raw URL + webhook |

## Every release

1. Bump `@version` in `github-repo-size.user.js` (fix → patch, feature → minor).
2. `node --check github-repo-size.user.js`
3. Test: react/react, torvalds/linux, a private repository, and a brand-new repository if size logic changed.
4. If the UI changed: `python3 scripts/capture_screenshots.py`
5. Commit and push to `main`.
6. Release:
   ```sh
   gh release create github-repo-size-v<version> --target main \
     --title "GitHub Repo Size <version>" --notes "<what changed>"
   ```
7. Check the workflow passed and both platforms show the new version.

## First release: 2.5.1 (2026-12-16)

### 1. Before releasing
- [x] `@version` is 2.5.1 in the script
- [x] `node --check github-repo-size.user.js` passes
- [x] Tested in the browser: react/react, torvalds/linux (partial, Scan files), a private repository, and throwaway
      repositories for the empty / `~size` / *Size pending* states
- [x] Screenshots and demo GIF regenerated from 2.5.x
- [x] Code meets the [Greasy Fork code rules](https://greasyfork.org/en/help/code-rules): readable, no remote code,
      no tracking, `@license MIT`, clear `@description`, no `@updateURL`/`@downloadURL`

### 2. Repository setup
- [x] Release workflow (`.github/workflows/release.yml`) pushed
- [x] `release` branch created
- [x] README Install buttons point at the `release` branch

### 3. Greasy Fork
- [x] Imported from the `main` raw URL with **Manual** sync
- [x] Additional info synced from `docs/greasyfork.md` (Markdown); demo GIF and screenshots render
- [x] Release webhook delivered and matched the script (`updated_scripts: [611094]`)

### 4. ScriptCat
- [x] Published (description pasted, changelog "First release…")
- [x] Sync URL set to the `release` raw URL, Auto Sync, description from `release`/`docs/greasyfork.md`
- [x] Webhook delivered (push + release answered `success`)

### 5. GitHub release
- [x] `github-repo-size-v2.5.1` published, workflow passed, `release` branch moved to the tag
- [x] Greasy Fork and ScriptCat links added to the READMEs
