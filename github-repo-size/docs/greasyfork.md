# GitHub Repo Size

**Know how big a repository is before you clone it.**

![Hovering the size pill, opening the popover, and copying the shallow clone command](https://raw.githubusercontent.com/OmiChrome/Userscripts/release/github-repo-size/assets/demo.gif)

## What you get

- 📦 **Size at a glance:** a pill next to the repository name shows its full size. Hover it to see where the number came from.
- 🗂️ **Where the space goes:** click the pill to see the latest commit's size and its 3 largest folders and files.
- ⚡ **Clone lighter:** copy a shallow clone command in one click. You get only the latest commit, so it's smaller and faster, and you can still commit, push, and pull.
- 🔒 **Private repositories too:** works on your private repositories with no token. It reads sizes from your signed-in GitHub session.

| Light | Dark |
|:-:|:-:|
| ![Popover in GitHub's light theme](https://raw.githubusercontent.com/OmiChrome/Userscripts/release/github-repo-size/assets/popover-light.png) | ![Popover in GitHub's dark theme](https://raw.githubusercontent.com/OmiChrome/Userscripts/release/github-repo-size/assets/popover-dark.png) |

## Good to know

| You see | It means |
|---|---|
| `~83 KB` | A brand-new repository. GitHub hasn't measured it yet, so the latest commit's size is shown. |
| `partial` | A huge repository (like Linux). Only some files could be counted. Hover it for details. |
| `Private` | A private repository you reach through an organization team. The script can't read its size. |

- **Limits:** GitHub allows 60 lookups an hour without a token. Each repository uses 1 or 2, and sizes are remembered for 6 hours. If you hit the limit, the script switches to Shields.io.
- **Privacy:** it only talks to GitHub, and to Shields.io as a fallback for public repositories. No tracking.
- **Settings:** open your userscript manager's menu on a GitHub page and choose **Open Settings**.

## Links

- Source, docs and changelog: [github.com/OmiChrome/Userscripts](https://github.com/OmiChrome/Userscripts/tree/main/github-repo-size)
- [How it works](https://github.com/OmiChrome/Userscripts/blob/main/github-repo-size/docs/how-it-works.md): data sources, rate limits, and a GitHub vs Shields.io benchmark
- Bugs and ideas: [open an issue](https://github.com/OmiChrome/Userscripts/issues)

<sub>MIT © OmiChrome · Not affiliated with GitHub.</sub>
