# GitHub Repo Size

A userscript (ScriptCat, Tampermonkey, Violentmonkey) that adds a size pill next to the repository name on GitHub.

**The pill** shows the full repository size: what a full `git clone` downloads, i.e. every commit and its history
(`.git`), excluding Git LFS objects and release assets. Hover it to see where the number came from, e.g.
*6.20 GB fetched in 1.54 s using GitHub API*.

**Click the pill** for a popover styled like GitHub's own *<> Code* menu:

| Part | Meaning |
|---|---|
| **Latest commit** | Size and file count of all files in the latest commit of the default branch, i.e. what you get on disk after a shallow clone. |
| **partial** label | Only shown for very large repos (such as Linux). GitHub then lists only part of the files, so the size and largest lists cover only those, and the real size is bigger. Hover it for the explanation. With no label, every file was counted. |
| **Largest folders / files** | The top 3 top-level folders and the top 3 files in the latest commit, with their share of it. Each links to the folder or file. |
| **Notes** | When found: Git LFS usage, submodules, and the size of the latest release's downloads, none of which are in the repo size. |
| **Shallow clone** | A `git clone --depth 1 …` command with a copy button. Hover the title or `?` for what it means. |

Close the popover with Escape or by clicking outside. *Refresh* and *Settings* are in the userscript manager's menu.

## Shallow clone

```sh
git clone --depth 1 https://github.com/OWNER/REPO.git
```

`--depth 1` downloads only the latest commit with no history. The clone is much smaller and faster, and you
can still edit, commit, push and pull as usual. To get the full history later:

```sh
git fetch --unshallow
```

Note that `--depth 1` also implies `--single-branch`. To fetch other branches later:
`git remote set-branches origin '*' && git fetch --depth 1`.

## Data sources

| Repo | Order |
|---|---|
| Public | 1. GitHub REST API (no token) → 2. Shields.io, only if GitHub fails with a rate limit, timeout, network or 5xx error. A 404 is never hidden by the fallback. |
| Private | Your signed-in github.com session: the script reads [github.com/settings/repositories](https://github.com/settings/repositories), which lists the size of every repo you own or directly collaborate on. Shields.io is never used for private repos. |

Results are cached locally for 6 hours (configurable), so revisiting a repo makes no requests.

### New repos show `~size` or "Size pending"

GitHub calculates a repo's size in the background, some time after a push. Until then its API (and Shields.io,
which reads the same value) reports **0**. The script never shows that 0: for public repos the pill shows the
latest commit's size with a `~` (e.g. `~83.0 KB`), for private repos *Size pending*, and a repo with no commits
shows *Empty*. A 0 result is re-checked after 10 minutes instead of being cached for hours.

### Private repos

- No token is needed. The request goes to github.com with your own cookies, the same as opening that page yourself.
- The settings page lists 30 repos per page with no search. The first lookup may read several pages; the result
  is kept in memory for 10 minutes, so other private repos you open after that are instant.
- Only repos **you own or are a direct collaborator on** appear there. Private repos you reach through an
  organization team are not listed and show **Private**.
- The latest commit size and largest files/folders need the API, so they are not shown for private repos (no token).

### GitHub token (disabled for now)

Token support is commented out in the script (search for `[token disabled]`). Restoring it would raise the API
limit to 5,000 requests/hour and enable the file breakdown for private repos.

## Rate limits

| Source | Limit | Requests per repo |
|---|---|---|
| GitHub REST API, no token | **60 requests/hour per IP address**, shared by everything on your network that calls the API without a token | 1 on first visit, +1 for the file breakdown the first time you open the popover |
| GitHub REST API, with token | 5,000 requests/hour (disabled) | same |
| Shields.io | No published limit; it is a free community service, so the script only uses it as a fallback | 1 |
| github.com pages (private repo list, `.gitattributes`, `.gitmodules`, release assets) | Normal browsing; does not count against the API quota | 1–3 |

When GitHub reports the limit is used up, the script stops calling the API until the reset time in GitHub's
`x-ratelimit-reset` header, and uses Shields.io instead. The pill's tooltip then says *(GitHub rate limit, so Shields.io was used)*.

## Benchmark: GitHub API vs Shields.io

Measured from one machine with `curl` (new connection per request, time to complete response), 2026-12-16.

**Cold (repo not recently requested by anyone), 10 repos:**

| Source | Mean |
|---|---|
| GitHub REST API `/repos/{owner}/{repo}` | **634 ms** |
| Shields.io `/github/repo-size/…json`, cache miss | 1,106 ms |
| Shields.io, same request again (Cloudflare cache hit) | 57 ms |

**Popular repos (react, linux), 4 rounds:** GitHub API averaged ~240 ms. Shields took ~1.1–1.4 s on the first
round and ~70–250 ms once cached.

**Takeaways**

- Shields.io calls the GitHub API itself on a cache miss, so a miss is always slower than calling GitHub directly
  (about 1.8× here).
- Shields is only faster on a Cloudflare cache hit, which lasts 5 minutes (`s-maxage=300`). The script caches
  results for 6 hours itself, so this rarely helps.
- **GitHub first, Shields as fallback** is the faster order, and it keeps load off Shields.io.

## Settings

ScriptCat shows them in its script settings; in other managers use the userscript menu, *Open Settings*.

| Setting | Default |
|---|---|
| Detect LFS, submodules & release assets | on |
| Cache duration | 6 h (0 disables) |

Menu commands: *Open Settings*, *Refresh Current Repo Size*, *Clear Repo Size Cache*.
