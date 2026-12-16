<div align="center">

<img src="assets/icon.svg" width="88" alt="">

# GitHub Repo Size

**Know how big a repository is before you clone it.**

[![Install](https://img.shields.io/badge/Install-userscript-2ea44f?style=for-the-badge&logo=github&logoColor=white)](https://raw.githubusercontent.com/OmiChrome/Userscripts/release/github-repo-size/github-repo-size.user.js)
[![Greasy Fork](https://img.shields.io/badge/Greasy_Fork-install-670000?style=for-the-badge&logo=greasyfork&logoColor=white)](https://greasyfork.org/en/scripts/611094-github-repo-size)
[![ScriptCat](https://img.shields.io/badge/ScriptCat-install-1f6feb?style=for-the-badge)](https://scriptcat.org/en/script-show-page/9665)

![Version](https://img.shields.io/greasyfork/v/611094?style=flat-square&label=version)

![ScriptCat](https://img.shields.io/badge/ScriptCat-✓-3c3c3c?style=flat-square)
![Tampermonkey](https://img.shields.io/badge/Tampermonkey-✓-00485b?style=flat-square&logo=tampermonkey&logoColor=white)
![Violentmonkey](https://img.shields.io/badge/Violentmonkey-✓-1f6feb?style=flat-square)
![No token needed](https://img.shields.io/badge/token-not_needed-8957e5?style=flat-square)
![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)

<img src="assets/demo.gif" width="760" alt="Hovering the size pill, opening the popover, and copying the shallow clone command">

</div>

<br>

## ✨ What you get

<table>
<tr>
<td width="42%">

### 📦 Size at a glance
A pill next to the repository name shows its full size. Hover it to see where the number came from.

</td>
<td><img src="assets/pill-tooltip.png" alt="Size pill with tooltip: 1.12 GB fetched in 1.43 s using GitHub API"></td>
</tr>
<tr>
<td>

### 🗂️ Where the space goes
Click the pill to see the latest commit's size and its **3 largest folders and files**. Each one links straight to it.

</td>
<td><img src="assets/feature-largest.png" alt="Largest folders and files in the latest commit"></td>
</tr>
<tr>
<td>

### ⚡ Clone lighter
Copy a **shallow clone** command in one click. You get only the latest commit, so it's smaller and faster, and you
can still commit, push, and pull.

</td>
<td><img src="assets/feature-clone.png" alt="Shallow clone command with copy button showing Copied!"></td>
</tr>
<tr>
<td>

### 🔒 Private repositories too
Works on your private repositories with **no token**. It reads sizes from your signed-in GitHub session.

</td>
<td align="center">✅ No setup<br>✅ No token<br>✅ No tracking</td>
</tr>
</table>

## 🚀 Install

1. Install a userscript manager: [ScriptCat](https://scriptcat.org), [Tampermonkey](https://www.tampermonkey.net) or [Violentmonkey](https://violentmonkey.github.io)
2. Click **[Install](https://raw.githubusercontent.com/OmiChrome/Userscripts/release/github-repo-size/github-repo-size.user.js)** and confirm (or install from [Greasy Fork](https://greasyfork.org/en/scripts/611094-github-repo-size) / [ScriptCat](https://scriptcat.org/en/script-show-page/9665))
3. Open any repository on GitHub 🎉

## 🌗 Fits right in

Built from GitHub's own icons, fonts and colors, so it follows your theme.

| Light | Dark |
|:-:|:-:|
| <img src="assets/popover-light.png" width="400" alt="Popover in GitHub's light theme"> | <img src="assets/popover-dark.png" width="400" alt="Popover in GitHub's dark theme"> |

## 💡 Good to know

| You see | It means |
|---|---|
| `~83 KB` | A brand-new repository. GitHub hasn't measured it yet, so the latest commit's size is shown. |
| `partial` | A huge repository (like Linux). Only some files could be counted. Hover it for details. |
| `Private` | A private repository you reach through an organization team. The script can't read its size. |

<details>
<summary><b>Is there a limit?</b></summary>
<br>

GitHub allows 60 lookups an hour without a token. Each repository uses 1 or 2, and sizes are remembered for 6 hours,
so normal browsing stays well under it. If you do hit the limit, the script quietly switches to Shields.io.

</details>

<details>
<summary><b>Does it send my data anywhere?</b></summary>
<br>

No. It only talks to GitHub, and to Shields.io as a fallback for public repositories. No tracking, no analytics.

</details>

<details>
<summary><b>How do I change settings?</b></summary>
<br>

Open your userscript manager's menu on any GitHub page and choose **Open Settings**. You can change how long sizes
are remembered and turn off the LFS, submodule and release checks.

</details>

<br>

📖 Curious how it works? Read **[How it works](docs/how-it-works.md)**: data sources, rate limits, and a GitHub vs Shields.io benchmark.<br>
🐛 Found a bug? [Open an issue](https://github.com/OmiChrome/Userscripts/issues).

<sub>MIT © OmiChrome · Not affiliated with GitHub.</sub>
