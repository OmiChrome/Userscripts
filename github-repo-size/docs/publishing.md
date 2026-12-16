# Publishing a release

Checklist for putting a new version out. The script needs no build step: the `.user.js` file is what users install.

## 1. Before releasing

- [ ] Bump `@version` in `github-repo-size.user.js` ([semver](https://semver.org): fix → patch, feature → minor).
      Userscript managers only update when this number goes up.
- [ ] `node --check github-repo-size.user.js`
- [ ] Try it on a few repositories: a normal one (react/react), a huge one (torvalds/linux), one of your private
      repositories, and a brand-new empty one if anything around sizes changed.
- [ ] If the UI changed, regenerate the screenshots: `python3 scripts/capture_screenshots.py`
- [ ] Commit and push to `main`.

## 2. GitHub (the Install button)

The README's **Install** button points at the raw file on `main`:

```
https://raw.githubusercontent.com/OmiChrome/Userscripts/main/github-repo-size/github-repo-size.user.js
```

Userscript managers recognise the `.user.js` ending and offer to install it, and they check this same URL for
updates. Pushing to `main` is the release. Optionally tag it: `git tag github-repo-size-v2.5.0 && git push --tags`.

## 3. Greasy Fork

1. Sign in at [greasyfork.org](https://greasyfork.org) and choose **Post a script**.
2. Under **Import**, paste the raw URL above and turn on **sync** so Greasy Fork picks up new versions
   automatically (or add the [GitHub webhook](https://greasyfork.org/en/users/webhook-info) for instant sync).
3. Additional info: paste a short version of the README and add `assets/demo.gif` as a screenshot.

The script already meets the [Greasy Fork code rules](https://greasyfork.org/en/help/code-rules): readable code,
nothing loaded from elsewhere, a clear `@description`, `@license MIT`, no tracking. It has no `@updateURL` or
`@downloadURL` on purpose: Greasy Fork doesn't allow pointing users at another download source, and managers fall
back to the install URL anyway.

After it's live, add a Greasy Fork badge next to the Install button in the README:

```md
[![Greasy Fork](https://img.shields.io/greasyfork/v/SCRIPT_ID?style=for-the-badge&logo=greasyfork)](https://greasyfork.org/scripts/SCRIPT_ID)
```

## 4. ScriptCat script list (optional)

[scriptcat.org](https://scriptcat.org) has its own script list. Post it there the same way, importing from the raw URL.
