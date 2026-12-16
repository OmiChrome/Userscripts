# How it works

The details behind [GitHub Repo Size](../README.md): where the numbers come from, what they mean, and the limits.

## What each number means

| Shown as | Meaning |
|---|---|
| **Pill** (e.g. `1.12 GB`) | What a full `git clone` downloads: every commit and its history. Git LFS files and release downloads aren't included. This is GitHub's own `size` value. |
| **Latest commit** | Total size and number of files in the latest commit of the default branch, uncompressed. Roughly what a shallow clone puts on disk. |
| **partial** | Very large repositories (such as Linux) have more files than GitHub lists in one response, so only part of them were counted. The real size is larger. |
| **Largest folders / files** | The 3 biggest top-level folders and the 3 biggest files in the latest commit, with their share of it. |
| **`~83 KB`** | A brand-new repository. GitHub hasn't measured it yet (its API says 0 for a few minutes after a push), so the latest commit's size is shown instead. |
| **Size pending** | The same, for a private repository. |
| **Empty** | The repository has no commits. |
| **Private** | A private repository the script can't read. See [Private repositories](#private-repositories). |

## Where the data comes from

| Repository | Source, in order |
|---|---|
| Public | 1. GitHub REST API, without a token<br>2. [Shields.io](https://shields.io), only when GitHub fails with a rate limit, timeout, network or server error. A 404 is never hidden by the fallback. |
| Private | Your signed-in github.com session. Shields.io is never used. |

Sizes are remembered for 6 hours (you can change this in Settings), so going back to a repository makes no requests.
A size of 0 is checked again after 10 minutes.

The popover's file list comes from one call to GitHub's
[Git Trees API](https://docs.github.com/en/rest/git/trees) (`git/trees/HEAD?recursive=1`) and is remembered with the size.
Repositories over 3 GB show a **Scan files** button instead of loading automatically, because their file list can be
20 MB or more.

## Private repositories

- **No token needed.** The script opens
  [github.com/settings/repositories](https://github.com/settings/repositories) with your own cookies, the same as
  visiting that page yourself. That page lists the size of every repository you own or directly collaborate on.
- It shows 30 repositories per page and has no search, so the first lookup may read a few pages. The list is kept
  for 10 minutes, so other private repositories you open after that are instant.
- Private repositories you can see only through an **organization team** aren't on that page, so they show *Private*.
- The file list needs the GitHub API, which can't read private repositories without a token, so it isn't shown for them.

### GitHub token (turned off for now)

Token support is commented out in the script; search it for `[token disabled]`. Turning it back on would raise the
API limit to 5,000 requests an hour and show the file list for private repositories.

## Rate limits

| Source | Limit | Requests per repository |
|---|---|---|
| GitHub API, no token | **60 an hour per IP address**, shared with anything else on your network that uses the API without a token | 1 for the size, +1 the first time you open the popover |
| Shields.io | No published limit. It's a free community service, so it's only a fallback. | 1 |
| github.com pages (private list, `.gitattributes`, `.gitmodules`, release assets) | Normal browsing. Doesn't use API quota. | 1–3 |

When GitHub says the limit is used up, the script stops calling the API until GitHub's reset time
(`x-ratelimit-reset`) and uses Shields.io instead. The pill's tooltip then says
*(GitHub rate limit, so Shields.io was used)*.

## Why GitHub first, not Shields.io

Measured with `curl` from one machine on 2026-12-16 (new connection per request).

| Source | Average time |
|---|---|
| GitHub REST API | **634 ms** |
| Shields.io, not cached yet | 1,106 ms |
| Shields.io, cached | 57 ms |

10 repositories that hadn't been requested recently. On popular repositories (react, linux), GitHub averaged about
240 ms.

- Shields.io asks the GitHub API itself when it doesn't have a cached answer, so it's slower than asking GitHub
  directly (about 1.8× here).
- Shields.io is only faster when it has the answer cached, which lasts 5 minutes. The script remembers sizes for
  6 hours itself, so that rarely helps.
- Asking GitHub first is faster and keeps load off a free community service.

## Shallow clone

```sh
git clone --depth 1 https://github.com/OWNER/REPO.git
```

`--depth 1` downloads only the latest commit. You can still commit, push and pull as usual.

| To… | Run |
|---|---|
| Get the full history later | `git fetch --unshallow` |
| Get other branches later | `git remote set-branches origin '*' && git fetch --depth 1` |

## Settings and menu

ScriptCat shows the settings on the script's settings page. In Tampermonkey and Violentmonkey, open the userscript
menu on a GitHub page and choose **Open Settings**.

| Setting | Default |
|---|---|
| Check for LFS, submodules and release files | On |
| Remember sizes for | 6 hours (0 turns it off) |

Menu commands: **Open Settings**, **Refresh Current Repo Size**, **Clear Repo Size Cache**.

## Privacy

The script only talks to GitHub (`api.github.com`, `github.com`, `raw.githubusercontent.com`) and, as a fallback for
public repositories, `img.shields.io`.
It sends nothing anywhere else, has no tracking, and stores sizes only in your userscript manager.
