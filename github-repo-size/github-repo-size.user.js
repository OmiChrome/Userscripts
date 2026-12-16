// ==UserScript==
// @name         GitHub Repo Size
// @namespace    https://github.com/OmiChrome/Userscripts
// @version      2.5.1
// @description  See how big a GitHub repository is before you clone it: full size, largest files and folders, and a one-click shallow clone command. Works on your private repos too, no token needed.
// @author       OmiChrome
// @license      MIT
// @homepageURL  https://github.com/OmiChrome/Userscripts/tree/main/github-repo-size
// @supportURL   https://github.com/OmiChrome/Userscripts/issues
// @icon         https://raw.githubusercontent.com/OmiChrome/Userscripts/main/github-repo-size/assets/icon-128.png
// @match        https://github.com/*
// @noframes
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_addValueChangeListener
// @grant        GM_registerMenuCommand
// @grant        GM_addStyle
// @grant        GM_setClipboard
// @grant        CAT_userConfig
// @grant        window.onurlchange
// @connect      api.github.com
// @connect      img.shields.io
// @connect      github.com
// @connect      raw.githubusercontent.com
// @run-at       document-start
// ==/UserScript==

/* ==UserConfig==
general:
  checkExtras:
    title: Check for LFS, submodules and release files
    description: Notes storage that isn't included in the size. Uses no GitHub API requests.
    type: checkbox
    default: true
  cacheTtlHours:
    title: Remember sizes for
    description: Hours to keep a repository's size before checking again (0 turns this off)
    type: number
    default: 6
    min: 0
    max: 168
    unit: h
# [token disabled] Token support is commented out for now. Private repos are
# read through the logged-in github.com session instead. To re-enable, restore
# this section and the blocks marked "[token disabled]" below.
# ---
# token:
#   githubToken:
#     title: GitHub Access Token (Optional)
#     description: Raises GitHub API rate limit from 60/hr to 5,000/hr. Sent only to api.github.com.
#     type: text
#     password: true
#     default: ""
 ==/UserConfig== */

(function () {
  'use strict'

  // =========================================================================
  // 1. Constants and Selectors
  // =========================================================================

  const LOG_PREFIX = '[gh-repo-size]'
  const CACHE_KEY = 'gh_repo_size_cache_v7'
  const RATE_LIMIT_KEY = 'gh_api_ratelimit_v2'
  const MAX_CACHE_ENTRIES = 400
  const RATE_LIMIT_SAFETY_MARGIN = 1
  const DEBOUNCE_MS = 80
  const ZERO_SIZE_RECHECK_MS = 10 * 60 * 1000
  // Above this full-repo size the file breakdown waits for a click (3 GB).
  const BREAKDOWN_AUTO_MAX_KIB = 3 * 1024 * 1024

  const API_ENDPOINTS = Object.freeze({
    githubRepo: (owner, repo) => `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    githubTree: (owner, repo, ref) => `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(ref)}?recursive=1`,
    shieldsRepo: (owner, repo) => `https://img.shields.io/github/repo-size/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}.json`,
    githubRaw: (owner, repo, ref, path) => `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/raw/${encodeURIComponent(ref)}/${path}`,
    githubReleaseAssets: (owner, repo, tag) => `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/expanded_assets/${encodeURIComponent(tag)}`,
  })

  const SELECTORS = Object.freeze({
    repoHeader: '#repo-title-component',
    innerFlexRow: ':scope > div.d-flex',
    visibilityLabels: '[data-testid="repo-visibility-label"], [data-component="Label"], .Label',
    branchPicker: '#ref-picker-repos-header-ref-selector, [data-testid="anchor-button"]',
    releaseTagLinks: 'a[href*="/releases/tag/"]',
    releaseAssetRow: 'li.Box-row',
    badgeWrap: '.gh-repo-size-wrap',
    badgeButton: '.gh-repo-size-badge',
  })

  // Top-level GitHub paths that are never repository owners.
  const IGNORED_ROUTES = new Set([
    'about', 'account', 'advisories', 'apps', 'codespaces', 'collections',
    'contact', 'customer-stories', 'dashboard', 'education', 'enterprise',
    'events', 'explore', 'features', 'gist', 'github-copilot', 'issues',
    'login', 'logout', 'marketplace', 'new', 'notifications', 'orgs',
    'organizations', 'pricing', 'pulls', 'readme', 'search', 'security',
    'sessions', 'settings', 'signup', 'site', 'solutions', 'sponsors',
    'stars', 'team', 'topics', 'trending', 'users', 'watching',
  ])

  const ERROR_CODES = Object.freeze({
    AUTH_REQUIRED: 'AUTH_REQUIRED',
    AUTH_INVALID: 'AUTH_INVALID',
    AUTH_FORBIDDEN: 'AUTH_FORBIDDEN',
    RATE_LIMIT: 'RATE_LIMIT',
    NOT_FOUND: 'NOT_FOUND',
    TIMEOUT: 'TIMEOUT',
    NETWORK: 'NETWORK',
    HTTP_ERROR: 'HTTP_ERROR',
    INVALID_JSON: 'INVALID_JSON',
    INVALID_RESPONSE: 'INVALID_RESPONSE',
  })

  // Official GitHub Octicon `database` (16x16 viewBox rendered at 12x12).
  const OCTICON_DATABASE = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M1 3.5c0-.626.292-1.165.7-1.59.406-.422.956-.767 1.579-1.041C4.525.32 6.195 0 8 0c1.805 0 3.475.32 4.722.869.622.274 1.172.62 1.578 1.04.408.426.7.965.7 1.591v9c0 .626-.292 1.165-.7 1.59-.406.422-.956.767-1.579 1.041C11.476 15.68 9.806 16 8 16c-1.805 0-3.475-.32-4.721-.869-.623-.274-1.173-.62-1.579-1.04-.408-.426-.7-.965-.7-1.591Zm1.5 0c0 .133.058.318.282.551.227.237.591.483 1.101.707C4.898 5.205 6.353 5.5 8 5.5c1.646 0 3.101-.295 4.118-.742.508-.224.873-.471 1.1-.708.224-.232.282-.417.282-.55 0-.133-.058-.318-.282-.551-.227-.237-.591-.483-1.101-.707C11.102 1.795 9.647 1.5 8 1.5c-1.646 0-3.101.295-4.118.742-.508.224-.873.471-1.1.708-.224.232-.282.417-.282.55Zm0 4.5c0 .133.058.318.282.551.227.237.591.483 1.101.707C4.898 9.705 6.353 10 8 10c1.646 0 3.101-.295 4.118-.742.508-.224.873-.471 1.1-.708.224-.232.282-.417.282-.55V5.724c-.241.15-.503.286-.778.407C11.475 6.68 9.805 7 8 7c-1.805 0-3.475-.32-4.721-.869a6.15 6.15 0 0 1-.779-.407Zm0 2.225V12.5c0 .133.058.318.282.55.227.237.592.484 1.1.708 1.016.447 2.471.742 4.118.742 1.647 0 3.102-.295 4.117-.742.51-.224.874-.47 1.101-.707.224-.233.282-.418.282-.551v-2.275c-.241.15-.503.285-.778.406-1.247.549-2.917.869-4.722.869-1.805 0-3.475-.32-4.721-.869a6.236 6.236 0 0 1-.779-.406Z"/></svg>'

  // =========================================================================
  // 2. Configuration Management
  // =========================================================================

  /**
   * Reads a single stored preference with a guaranteed fallback when unset.
   *
   * @param {string} key
   * @param {*} fallback
   * @returns {*}
   */
  function readPreference(key, fallback) {
    const val = GM_getValue(key, fallback)
    return val === undefined || val === null ? fallback : val
  }

  /**
   * Returns a normalized snapshot of all user configuration values.
   *
   * @returns {{checkExtras: boolean, cacheTtlMs: number, githubToken: string}}
   */
  function getConfig() {
    const hours = Number(readPreference('general.cacheTtlHours', 6))
    return {
      checkExtras: Boolean(readPreference('general.checkExtras', true)),
      cacheTtlMs: Math.max(0, Number.isFinite(hours) ? hours : 6) * 3600 * 1000,
      // [token disabled] githubToken: String(readPreference('token.githubToken', '')).trim(),
      githubToken: '',
    }
  }

  // =========================================================================
  // 3. Logging and Error Handling
  // =========================================================================

  /**
   * Structured error carrying a machine-readable error code and HTTP status so
   * orchestration can decide whether falling back to Shields.io is appropriate.
   */
  class RepoSizeError extends Error {
    /**
     * @param {string} code - One of ERROR_CODES.
     * @param {string} message - Human-readable error summary (must never contain tokens).
     * @param {{status?: number, retryableToShields?: boolean}} [meta]
     */
    constructor(code, message, { status = 0, retryableToShields = false } = {}) {
      super(message)
      this.name = 'RepoSizeError'
      this.code = code
      this.status = status
      this.retryableToShields = retryableToShields
    }
  }

  function logInfo(...args) {
    console.log(LOG_PREFIX, ...args)
  }

  function logWarn(...args) {
    console.warn(LOG_PREFIX, ...args)
  }

  /**
   * Parses an HTTP header block case-insensitively.
   *
   * @param {string} rawHeaders
   * @param {string} name
   * @returns {string|null}
   */
  function getHeader(rawHeaders, name) {
    if (!rawHeaders) return null
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const match = rawHeaders.match(new RegExp(`^${escaped}:\\s*(.+)$`, 'im'))
    return match ? match[1].trim() : null
  }

  /**
   * Maps a non-2xx GitHub REST API response into a typed RepoSizeError so
   * authentication failures, missing repos, rate limits, and server errors are
   * handled distinctly without leaking token material.
   *
   * @param {{status: number, responseHeaders?: string, responseText?: string}} res
   * @param {boolean} isAuthed
   * @returns {RepoSizeError}
   */
  function classifyGitHubHttpError(res, isAuthed) {
    const status = res.status || 0
    const remaining = getHeader(res.responseHeaders, 'x-ratelimit-remaining')
    const retryAfter = getHeader(res.responseHeaders, 'retry-after')
    let apiMessage = ''

    try {
      const parsed = JSON.parse(res.responseText || '{}')
      if (typeof parsed.message === 'string') apiMessage = parsed.message
    }
    catch {
      // Ignore non-JSON error bodies from proxies or edge nodes.
    }

    const isRateLimit = status === 429
      || (status === 403 && (remaining === '0' || Boolean(retryAfter) || /rate limit/i.test(apiMessage)))

    if (isRateLimit) {
      return new RepoSizeError(
        ERROR_CODES.RATE_LIMIT,
        'GitHub rate limit',
        { status, retryableToShields: true },
      )
    }

    if (status === 401) {
      return new RepoSizeError(
        ERROR_CODES.AUTH_INVALID,
        'GitHub auth failed (401)',
        { status, retryableToShields: !isAuthed },
      )
    }

    if (status === 403) {
      return new RepoSizeError(
        ERROR_CODES.AUTH_FORBIDDEN,
        'GitHub forbidden (403)',
        { status, retryableToShields: !isAuthed },
      )
    }

    if (status === 404) {
      return new RepoSizeError(
        ERROR_CODES.NOT_FOUND,
        'Repo not found (404)',
        { status, retryableToShields: false },
      )
    }

    // 5xx and unexpected HTTP errors are transient; allow Shields.io fallback on public repos.
    return new RepoSizeError(
      ERROR_CODES.HTTP_ERROR,
      `GitHub HTTP ${status}`,
      { status, retryableToShields: true },
    )
  }

  // =========================================================================
  // 4. Size Parsing and Formatting
  // =========================================================================

  const SIZE_UNIT_TO_KIB = Object.freeze({
    b: 1 / 1024,
    bytes: 1 / 1024,
    kib: 1,
    kb: 1,
    mib: 1024,
    mb: 1024,
    gib: 1024 ** 2,
    gb: 1024 ** 2,
    tib: 1024 ** 3,
    tb: 1024 ** 3,
  })

  /**
   * Formats a size expressed in KiB (1024-based) using KB / MB / GB / TB labels.
   *
   * @param {number|null|undefined} kib
   * @returns {string}
   */
  function formatKiB(kib) {
    if (kib == null || Number.isNaN(kib)) return 'N/A'
    if (kib === 0) return '0 B'
    const bytes = kib * 1024
    if (bytes >= 1024 ** 4) return `${(bytes / 1024 ** 4).toFixed(2)} TB`
    if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`
    if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(2)} MB`
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${Math.round(bytes)} B`
  }

  /**
   * Normalizes IEC display units (KiB/MiB/GiB/TiB) to KB/MB/GB/TB.
   *
   * @param {string} raw
   * @returns {string}
   */
  function normalizeUnitLabel(raw) {
    return String(raw || '').trim().replace(/\b([KMGT])iB\b/gi, '$1B')
  }

  /**
   * Formats a millisecond duration cleanly for the popover timing row.
   *
   * @param {number|null|undefined} ms
   * @returns {string}
   */
  function formatDuration(ms) {
    if (ms == null || !Number.isFinite(ms)) return 'N/A'
    if (ms < 1000) return `${Math.round(ms)} ms`
    return `${(ms / 1000).toFixed(2)} s`
  }

  /**
   * Parses size labels such as "50.5 MiB", "1 KiB", "1.7 MB", or "123 Bytes"
   * into KiB. Handles both IEC (Shields.io) and SI (GitHub release HTML) units.
   *
   * @param {string} raw
   * @returns {number|null}
   */
  function parseSizeToKiB(raw) {
    const match = String(raw || '').trim().match(/^(\d+(?:\.\d+)?)\s*(Bytes|B|KiB|MiB|GiB|TiB|kB|KB|MB|GB|TB)$/i)
    if (!match) return null
    const value = parseFloat(match[1])
    const mult = SIZE_UNIT_TO_KIB[match[2].toLowerCase()]
    return mult ? value * mult : null
  }

  // =========================================================================
  // 5. Cache Management
  // =========================================================================

  // Hydrate persistent caches once in memory to avoid repeated JSON.parse calls
  // on every GitHub SPA navigation.
  let memoryCache = null
  let rateLimitState = null

  function ensureCacheLoaded() {
    if (memoryCache) return memoryCache
    try {
      const parsed = JSON.parse(GM_getValue(CACHE_KEY, '{}'))
      memoryCache = parsed && typeof parsed === 'object' ? parsed : {}
    }
    catch {
      memoryCache = {}
    }
    return memoryCache
  }

  /**
   * Returns a valid cached result if present and within TTL, or null.
   *
   * @param {string} repoKey - Lowercase "owner/repo".
   * @param {number} ttlMs
   * @returns {object|null}
   */
  function getCachedResult(repoKey, ttlMs) {
    if (ttlMs <= 0) return null
    const cache = ensureCacheLoaded()
    const entry = cache[repoKey]
    if (!entry || Date.now() - entry.ts > ttlMs) return null
    // GitHub reports size 0 until it has calculated it after a push; re-check soon.
    if (entry.kib === 0 && Date.now() - entry.ts > ZERO_SIZE_RECHECK_MS) return null
    return entry
  }

  /**
   * Persists a repository size payload to both the in-memory map and GM storage,
   * pruning the oldest entries beyond MAX_CACHE_ENTRIES to cap memory growth.
   *
   * @param {string} repoKey
   * @param {object} payload
   */
  function setCachedResult(repoKey, payload) {
    const cache = ensureCacheLoaded()
    cache[repoKey] = { ...payload, ts: Date.now() }

    const keys = Object.keys(cache)
    if (keys.length > MAX_CACHE_ENTRIES) {
      keys
        .sort((a, b) => (cache[a].ts || 0) - (cache[b].ts || 0))
        .slice(0, keys.length - MAX_CACHE_ENTRIES)
        .forEach(k => delete cache[k])
    }

    GM_setValue(CACHE_KEY, JSON.stringify(cache))
  }

  /**
   * Adds fields to an existing cache entry without resetting its timestamp.
   *
   * @param {string} repoKey
   * @param {object} patch
   */
  function patchCachedResult(repoKey, patch) {
    const cache = ensureCacheLoaded()
    if (!cache[repoKey]) return
    Object.assign(cache[repoKey], patch)
    GM_setValue(CACHE_KEY, JSON.stringify(cache))
  }

  /**
   * Clears both repository size cache and stored rate-limit cooldowns.
   */
  function clearAllCaches() {
    memoryCache = {}
    rateLimitState = { unauth: null, token: null }
    GM_deleteValue(CACHE_KEY)
    GM_deleteValue(RATE_LIMIT_KEY)
  }

  function ensureRateLimitLoaded() {
    if (rateLimitState) return rateLimitState
    try {
      const parsed = JSON.parse(GM_getValue(RATE_LIMIT_KEY, '{}'))
      rateLimitState = {
        unauth: parsed?.unauth || null,
        token: parsed?.token || null,
      }
    }
    catch {
      rateLimitState = { unauth: null, token: null }
    }
    return rateLimitState
  }

  /**
   * Checks whether a GitHub API bucket ('unauth' or 'token') is currently
   * cooling down after hitting its rate limit. Avoids burning a failing HTTP
   * round-trip on every page navigation until the reset window passes.
   *
   * @param {'unauth'|'token'} bucket
   * @returns {boolean}
   */
  function isBucketRateLimited(bucket) {
    const info = ensureRateLimitLoaded()[bucket]
    if (!info || !info.resetAt) return false
    if (Date.now() >= info.resetAt) {
      rateLimitState[bucket] = null
      return false
    }
    return info.remaining != null && info.remaining <= RATE_LIMIT_SAFETY_MARGIN
  }

  /**
   * Records GitHub's `x-ratelimit-*` headers so subsequent requests know when
   * quota is nearly exhausted and when it resets.
   *
   * @param {'unauth'|'token'} bucket
   * @param {string} rawHeaders
   */
  function recordGitHubRateLimit(bucket, rawHeaders) {
    const remStr = getHeader(rawHeaders, 'x-ratelimit-remaining')
    const rstStr = getHeader(rawHeaders, 'x-ratelimit-reset')
    if (!remStr && !rstStr) return

    const state = ensureRateLimitLoaded()
    state[bucket] = {
      remaining: remStr != null ? Number(remStr) : null,
      resetAt: rstStr != null ? Number(rstStr) * 1000 : null,
    }
    GM_setValue(RATE_LIMIT_KEY, JSON.stringify(state))
  }

  // =========================================================================
  // 6. HTTP Request Utilities
  // =========================================================================

  /**
   * Promisified wrapper around Tampermonkey/ScriptCat's `GM_xmlhttpRequest`,
   * which bypasses page CSP and CORS restrictions for declared `@connect` hosts.
   *
   * @param {string} url
   * @param {{headers?: object, timeout?: number, onHeaders?: (raw: string) => void}} [opts]
   * @returns {Promise<{status: number, responseText: string, responseHeaders: string}>}
   */
  function gmRequest(url, { headers = {}, timeout = 10000, onHeaders } = {}) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        timeout,
        headers,
        onload: (res) => {
          if (onHeaders && res.responseHeaders) {
            onHeaders(res.responseHeaders)
          }
          resolve(res)
        },
        onerror: () => reject(new RepoSizeError(ERROR_CODES.NETWORK, 'Network error', { retryableToShields: true })),
        ontimeout: () => reject(new RepoSizeError(ERROR_CODES.TIMEOUT, 'Timed out', { retryableToShields: true })),
      })
    })
  }

  /**
   * Executes a GET request and parses its JSON body, distinguishing network,
   * timeout, HTTP status, and malformed JSON failures.
   *
   * @param {string} url
   * @param {{headers?: object, timeout?: number, onHeaders?: (raw: string) => void, classifyHttp?: (res: object) => RepoSizeError}} [opts]
   * @returns {Promise<*>}
   */
  async function gmRequestJson(url, opts = {}) {
    const res = await gmRequest(url, {
      ...opts,
      headers: { Accept: 'application/json', ...(opts.headers || {}) },
    })

    if (res.status < 200 || res.status >= 300) {
      if (typeof opts.classifyHttp === 'function') {
        throw opts.classifyHttp(res)
      }
      throw new RepoSizeError(ERROR_CODES.HTTP_ERROR, `HTTP ${res.status}`, {
        status: res.status,
        retryableToShields: res.status >= 500 || res.status === 429,
      })
    }

    try {
      return JSON.parse(res.responseText)
    }
    catch {
      throw new RepoSizeError(ERROR_CODES.INVALID_JSON, 'Received malformed JSON response', {
        status: res.status,
        retryableToShields: true,
      })
    }
  }

  // =========================================================================
  // 7. GitHub REST API Service (Primary Data Source)
  // =========================================================================

  /**
   * Fetches full repository storage size (in KiB, including `.git` history)
   * from GitHub's REST API.
   *
   * @param {string} owner
   * @param {string} repo
   * @param {string} [token]
   * @returns {Promise<{text: string, kib: number, defaultBranch: string|null, isPrivate: boolean, source: string, method: string}>}
   */
  async function fetchRepoSizeFromGitHub(owner, repo, token = '') {
    const isAuthed = Boolean(token)
    const bucket = isAuthed ? 'token' : 'unauth'

    if (isBucketRateLimited(bucket)) {
      throw new RepoSizeError(
        ERROR_CODES.RATE_LIMIT,
        'GitHub rate limit',
        { status: 429, retryableToShields: true },
      )
    }

    const url = API_ENDPOINTS.githubRepo(owner, repo)
    const headers = {
      Accept: 'application/vnd.github+json',
      ...(isAuthed ? { Authorization: `Bearer ${token}` } : {}),
    }

    const data = await gmRequestJson(url, {
      headers,
      timeout: 10000,
      onHeaders: raw => recordGitHubRateLimit(bucket, raw),
      classifyHttp: res => classifyGitHubHttpError(res, isAuthed),
    })

    if (!data || typeof data.size !== 'number' || !Number.isFinite(data.size) || data.size < 0) {
      throw new RepoSizeError(
        ERROR_CODES.INVALID_RESPONSE,
        'GitHub API response missing valid numeric size',
        { retryableToShields: true },
      )
    }

    return {
      text: formatKiB(data.size),
      kib: data.size,
      defaultBranch: typeof data.default_branch === 'string' ? data.default_branch : null,
      isPrivate: Boolean(data.private),
      source: isAuthed ? 'GitHub API (token)' : 'GitHub API',
      method: isAuthed ? 'github_token' : 'github_unauth',
    }
  }

  // =========================================================================
  // 8. Shields.io Fallback Service (Secondary Data Source, Public Only)
  // =========================================================================

  /**
   * Fetches full repository storage size from Shields.io as a secondary
   * fallback when GitHub's REST API fails or hits rate limits on public repos.
   *
   * @param {string} owner
   * @param {string} repo
   * @returns {Promise<{text: string, kib: number, source: string, method: string}>}
   */
  async function fetchRepoSizeFromShields(owner, repo) {
    const data = await gmRequestJson(API_ENDPOINTS.shieldsRepo(owner, repo), { timeout: 10000 })
    const rawValue = String(data?.value ?? data?.message ?? '').trim()
    const kib = parseSizeToKiB(rawValue)
    if (kib === null) {
      throw new RepoSizeError(ERROR_CODES.INVALID_RESPONSE, `Shields.io returned unusable size: "${rawValue}"`)
    }
    return {
      text: normalizeUnitLabel(rawValue),
      kib,
      source: 'Shields.io',
      method: 'shields',
    }
  }

  // =========================================================================
  // 8a. Latest-Commit File Breakdown (Git Trees API)
  // =========================================================================

  /**
   * Lists every file of the default branch's latest commit in one call to
   * `git/trees/HEAD?recursive=1` (1 request of the 60/hr quota) and returns
   * the working tree total plus the largest files and top-level folders.
   * GitHub truncates the list above ~100k entries / 7 MB, flagged as `truncated`.
   *
   * @param {string} owner
   * @param {string} repo
   * @param {{fresh?: boolean}} [opts] - fresh: bypass the browser's HTTP cache.
   * @returns {Promise<{totalBytes: number, fileCount: number, truncated: boolean, topFiles: Array<{path: string, bytes: number}>, topFolders: Array<{path: string, bytes: number}>}>}
   */
  async function fetchTreeBreakdown(owner, repo, { fresh = false } = {}) {
    if (isBucketRateLimited('unauth')) {
      throw new RepoSizeError(ERROR_CODES.RATE_LIMIT, 'GitHub rate limit')
    }

    // GitHub sends max-age=60, so right after a push the browser can replay a stale
    // "empty repository" answer. A unique query parameter forces a fresh request.
    const url = API_ENDPOINTS.githubTree(owner, repo, 'HEAD') + (fresh ? `&_=${Date.now()}` : '')
    const data = await gmRequestJson(url, {
      headers: { Accept: 'application/vnd.github+json' },
      timeout: 30000,
      onHeaders: raw => recordGitHubRateLimit('unauth', raw),
      classifyHttp: res => classifyGitHubHttpError(res, false),
    })

    if (!Array.isArray(data?.tree)) {
      throw new RepoSizeError(ERROR_CODES.INVALID_RESPONSE, 'Unexpected tree response')
    }

    const files = []
    const folders = new Map()
    let totalBytes = 0
    for (const entry of data.tree) {
      if (entry.type !== 'blob' || typeof entry.size !== 'number') continue
      totalBytes += entry.size
      files.push({ path: entry.path, bytes: entry.size })
      const slash = entry.path.indexOf('/')
      if (slash > 0) {
        const top = entry.path.slice(0, slash)
        folders.set(top, (folders.get(top) || 0) + entry.size)
      }
    }

    const byBytes = (a, b) => b.bytes - a.bytes
    return {
      totalBytes,
      fileCount: files.length,
      truncated: Boolean(data.truncated),
      topFiles: files.sort(byBytes).slice(0, 3),
      topFolders: [...folders].map(([path, bytes]) => ({ path, bytes })).sort(byBytes).slice(0, 3),
    }
  }

  // =========================================================================
  // 8b. Logged-in Session Source (Private Repos, No Token)
  // =========================================================================

  // github.com/settings/repositories lists every repo the signed-in user owns
  // or collaborates on, with its size, 30 per page and no search. One scrape
  // fills this map for all of them, so later private repos are instant.
  const SESSION_MAX_PAGES = 20
  const SESSION_MAP_TTL_MS = 10 * 60 * 1000
  let sessionSizes = { ts: 0, map: new Map(), complete: false }

  /**
   * Fetches one page of /settings/repositories with the user's own cookies
   * (same-origin fetch) and returns `[repoKey, sizeText]` pairs.
   *
   * @param {number} page
   * @returns {Promise<Array<[string, string]>>}
   */
  async function fetchSessionRepoPage(page) {
    let res
    try {
      res = await fetch(`/settings/repositories?page=${page}`, {
        credentials: 'same-origin',
        headers: { Accept: 'text/html' },
      })
    }
    catch {
      throw new RepoSizeError(ERROR_CODES.NETWORK, 'Network error')
    }
    if (res.redirected && /\/(login|session)/.test(new URL(res.url).pathname)) {
      throw new RepoSizeError(ERROR_CODES.AUTH_REQUIRED, 'Sign in to see private size')
    }
    if (!res.ok) {
      throw new RepoSizeError(ERROR_CODES.HTTP_ERROR, `GitHub HTTP ${res.status}`, { status: res.status })
    }

    const doc = new DOMParser().parseFromString(await res.text(), 'text/html')
    const pairs = []
    for (const row of doc.querySelectorAll('.js-collab-repo')) {
      const href = row.querySelector('a[href^="/"]')?.getAttribute('href') || ''
      const parts = href.split('/').filter(Boolean)
      if (parts.length !== 2) continue
      const sizeMatch = (row.querySelector('.text-small')?.textContent || '')
        .match(/(\d+(?:\.\d+)?)\s*(Bytes|B|KB|MB|GB|TB)\b/i)
      if (sizeMatch) pairs.push([`${parts[0]}/${parts[1]}`.toLowerCase(), `${sizeMatch[1]} ${sizeMatch[2]}`])
    }
    return pairs
  }

  /**
   * Looks up a repository's size from the signed-in user's repository list.
   * Works for private repos without a token. Only covers repos the user owns
   * or is a direct collaborator on (not repos reached via org teams).
   *
   * @param {string} owner
   * @param {string} repo
   * @returns {Promise<{text: string, kib: number, source: string, method: string}>}
   */
  async function fetchRepoSizeFromSession(owner, repo) {
    const key = `${owner}/${repo}`.toLowerCase()
    if (Date.now() - sessionSizes.ts > SESSION_MAP_TTL_MS) {
      sessionSizes = { ts: Date.now(), map: new Map(), complete: false }
    }

    const toResult = (sizeText) => {
      const kib = parseSizeToKiB(sizeText)
      return { text: normalizeUnitLabel(sizeText), kib, source: 'your GitHub session', method: 'session' }
    }

    if (sessionSizes.map.has(key)) return toResult(sessionSizes.map.get(key))

    if (!sessionSizes.complete) {
      let previousFirst = null
      for (let page = 1; page <= SESSION_MAX_PAGES; page++) {
        const pairs = await fetchSessionRepoPage(page)
        // Pages past the end repeat the last page, so stop on a repeat.
        if (!pairs.length || pairs[0][0] === previousFirst) break
        previousFirst = pairs[0][0]
        for (const [k, v] of pairs) sessionSizes.map.set(k, v)
        if (sessionSizes.map.has(key)) return toResult(sessionSizes.map.get(key))
        if (pairs.length < 30) break
      }
      sessionSizes.complete = true
    }

    throw new RepoSizeError(ERROR_CODES.NOT_FOUND, 'Not in your repo list')
  }

  // =========================================================================
  // 9. Repository Metadata and Extras Detection
  // =========================================================================

  /**
   * Extracts `{ owner, repo, key }` from the current GitHub URL pathname, or
   * returns null for non-repository routes.
   *
   * @returns {{owner: string, repo: string, key: string}|null}
   */
  function parseRepoFromUrl() {
    const parts = location.pathname.split('/').filter(Boolean)
    if (parts.length < 2) return null
    const [owner, repo] = parts
    if (IGNORED_ROUTES.has(owner.toLowerCase()) || owner.startsWith('.')) return null
    return { owner, repo, key: `${owner}/${repo}`.toLowerCase() }
  }

  /**
   * Checks GitHub's repository header visibility badge to determine if the
   * current page belongs to a private repository.
   *
   * @param {Element} container
   * @returns {boolean}
   */
  function isPrivateRepo(container) {
    const labels = container.querySelectorAll(SELECTORS.visibilityLabels)
    for (const label of labels) {
      const text = label.textContent.trim().toLowerCase()
      if (text === 'private' || text.startsWith('private ')) return true
    }
    return false
  }

  /**
   * Detects the active branch/ref from the URL or branch picker, falling back
   * to `'HEAD'` when none is needed.
   *
   * @returns {string}
   */
  function detectRefFromPage() {
    const urlMatch = location.pathname.match(/^\/[^/]+\/[^/]+\/(?:tree|blob)\/([^/]+)/)
    if (urlMatch) return decodeURIComponent(urlMatch[1])
    const btn = document.querySelector(SELECTORS.branchPicker)
    const aria = btn?.getAttribute('aria-label') || ''
    const match = aria.match(/^(.+?)\s+branch$/i)
    if (match) return match[1].trim()
    const text = btn?.textContent?.trim()
    return text && !text.includes(' ') ? text : 'HEAD'
  }

  /**
   * Scans the repository sidebar for the latest release tag link.
   *
   * @param {string} owner
   * @param {string} repo
   * @returns {string|null}
   */
  function detectLatestReleaseTagFromPage(owner, repo) {
    const prefix = `/${owner}/${repo}/releases/tag/`.toLowerCase()
    for (const link of document.querySelectorAll(SELECTORS.releaseTagLinks)) {
      const href = link.getAttribute('href') || ''
      if (href.toLowerCase().startsWith(prefix)) {
        return decodeURIComponent(href.slice(prefix.length).split(/[?#]/)[0])
      }
    }
    return null
  }

  /**
   * Fetches zero-API-quota storage signals excluded from GitHub's `size` field:
   * Git LFS tracking (`.gitattributes`), submodules (`.gitmodules`), and latest
   * release asset sizes (`expanded_assets`).
   *
   * @param {string} owner
   * @param {string} repo
   * @returns {Promise<{hasLfs: boolean, submoduleCount: number, releaseTag: string|null, releaseAssetCount: number, releaseAssetsText: string|null}>}
   */
  async function fetchExtras(owner, repo) {
    const ref = detectRefFromPage()
    const releaseTag = detectLatestReleaseTagFromPage(owner, repo)

    const [attrRes, modRes, relRes] = await Promise.all([
      gmRequest(API_ENDPOINTS.githubRaw(owner, repo, ref, '.gitattributes'), { timeout: 6000 }).catch(() => null),
      gmRequest(API_ENDPOINTS.githubRaw(owner, repo, ref, '.gitmodules'), { timeout: 6000 }).catch(() => null),
      releaseTag
        ? gmRequest(API_ENDPOINTS.githubReleaseAssets(owner, repo, releaseTag), {
            headers: { 'X-Requested-With': 'XMLHttpRequest' },
            timeout: 6000,
          }).catch(() => null)
        : Promise.resolve(null),
    ])

    const hasLfs = Boolean(attrRes && attrRes.status === 200 && /filter=lfs/i.test(attrRes.responseText))
    const submoduleCount = modRes && modRes.status === 200
      ? (modRes.responseText.match(/\[submodule\s/g) || []).length
      : 0

    let releaseAssetsKiB = null
    let releaseAssetCount = 0
    if (relRes && relRes.status === 200 && relRes.responseText) {
      const doc = new DOMParser().parseFromString(relRes.responseText, 'text/html')
      let sumKiB = 0
      for (const row of doc.querySelectorAll(SELECTORS.releaseAssetRow)) {
        for (const span of row.querySelectorAll('span')) {
          const parsed = parseSizeToKiB(span.textContent)
          if (parsed !== null) {
            sumKiB += parsed
            releaseAssetCount += 1
            break
          }
        }
      }
      if (releaseAssetCount > 0) releaseAssetsKiB = sumKiB
    }

    return {
      hasLfs,
      submoduleCount,
      releaseTag,
      releaseAssetCount,
      releaseAssetsText: releaseAssetsKiB != null ? formatKiB(releaseAssetsKiB) : null,
    }
  }

  // =========================================================================
  // 10. Data Resolution and Fallback Orchestration
  // =========================================================================

  // Deduplicates concurrent fetches for the same repo across SPA events/observers.
  const inFlightRequests = new Map()

  /**
   * Executes a GitHub-API-primary -> Shields.io-fallback operation for public
   * repositories, or a strict token-only GitHub API call for private repos.
   *
   * Priority for public repos:
   *   1. GitHub REST API (unauthenticated)
   *   2. [token disabled] GitHub REST API with a token
   *   3. Shields.io (only when GitHub API failed with a retryable error)
   *
   * Priority for private repos:
   *   1. Signed-in github.com session (callSession) — NEVER falls back to Shields.io.
   *   A public-looking repo that the API reports as 404 is also tried through
   *   the session, in case the visibility label was not detected.
   *
   * @template T
   * @param {{isPrivate: boolean, token: string, callGitHub: (tok: string) => Promise<T>, callShields: () => Promise<T>, callSession?: () => Promise<T>}} params
   * @returns {Promise<{data: T, warning: string|null}>}
   */
  async function fetchWithSourcePriority({ isPrivate, token, callGitHub, callShields, callSession }) {
    if (isPrivate) {
      if (!callSession) {
        throw new RepoSizeError(ERROR_CODES.AUTH_REQUIRED, 'Private repo')
      }
      const data = await callSession()
      return { data, warning: null }
      // [token disabled]
      // if (!token) throw new RepoSizeError(ERROR_CODES.AUTH_REQUIRED, 'Private repo needs a token')
      // return { data: await callGitHub(token), warning: null }
    }

    // 1. Public primary: unauthenticated GitHub REST API.
    let ghError = null
    try {
      const data = await callGitHub('')
      return { data, warning: null }
    }
    catch (err) {
      ghError = err
    }

    if (ghError.code === ERROR_CODES.NOT_FOUND && callSession) {
      try {
        return { data: await callSession(), warning: null }
      }
      catch {
        throw ghError
      }
    }

    // [token disabled] 2. If unauthenticated GitHub API failed in a way a token
    //    can fix (rate limit, network hiccup), retry with the configured token.
    let warning = null
    // if (token && ghError.retryableToShields) {
    //   try {
    //     const data = await callGitHub(token)
    //     return { data, warning: null }
    //   }
    //   catch (tokenErr) {
    //     ghError = tokenErr
    //     if (tokenErr.code === ERROR_CODES.AUTH_INVALID || tokenErr.code === ERROR_CODES.AUTH_FORBIDDEN) {
    //       warning = tokenErr.message
    //     }
    //   }
    // }

    // Do not conceal genuine missing repositories (404) with third-party fallbacks.
    if (!ghError.retryableToShields) {
      throw ghError
    }

    // 3. Secondary fallback: Shields.io for public repositories only.
    try {
      const data = await callShields()
      return {
        data,
        warning: warning || ghError.message,
      }
    }
    catch {
      throw new RepoSizeError(
        ghError.code,
        `${ghError.message}; Shields failed too`,
      )
    }
  }

  /**
   * Resolves full repository size, code-only size, and zero-quota extras in
   * parallel, backed by TTL caching and in-flight deduplication.
   *
   * @param {string} owner
   * @param {string} repo
   * @param {{isPrivate?: boolean, forceRefresh?: boolean}} [opts]
   * @returns {Promise<object>}
   */
  async function resolveRepoData(owner, repo, { isPrivate = false, forceRefresh = false } = {}) {
    const config = getConfig()
    const repoKey = `${owner}/${repo}`.toLowerCase()

    if (!forceRefresh) {
      const cached = getCachedResult(repoKey, config.cacheTtlMs)
      if (cached) return { ...cached, fromCache: true }
    }

    if (inFlightRequests.has(repoKey)) {
      return inFlightRequests.get(repoKey)
    }

    const promise = (async () => {
      const startTime = performance.now()
      let sizeMs = null
      try {
        const repoSizeTask = fetchWithSourcePriority({
          isPrivate,
          token: config.githubToken,
          callGitHub: tok => fetchRepoSizeFromGitHub(owner, repo, tok),
          callShields: () => fetchRepoSizeFromShields(owner, repo),
          callSession: () => fetchRepoSizeFromSession(owner, repo),
        }).then((outcome) => {
          // Time of the size lookup alone, shown in the pill tooltip.
          sizeMs = Math.round(performance.now() - startTime)
          return outcome
        })

        const extrasTask = config.checkExtras
          ? fetchExtras(owner, repo).catch(() => null)
          : Promise.resolve(null)

        const [repoSizeOutcome, extras] = await Promise.all([
          repoSizeTask,
          extrasTask,
        ])

        const result = {
          ...repoSizeOutcome.data,
          fallbackReason: repoSizeOutcome.warning,
          extras,
          fetchMs: sizeMs ?? Math.round(performance.now() - startTime),
        }

        setCachedResult(repoKey, result)
        return { ...result, fromCache: false }
      }
      finally {
        inFlightRequests.delete(repoKey)
      }
    })()

    inFlightRequests.set(repoKey, promise)
    return promise
  }

  // =========================================================================
  // 11. DOM Manipulation and UI Rendering
  // =========================================================================

  let stylesInjected = false
  let activePopover = null
  let activeModal = null
  let activeBadgeRef = null
  let activeRenderKey = ''

  /**
   * Injects GitHub Primer-matched CSS once via `GM_addStyle` (bypasses CSP).
   */
  function injectStyles() {
    if (stylesInjected) return
    stylesInjected = true

    GM_addStyle(`
      .gh-repo-size-wrap {
        position: relative;
        display: inline-flex;
        align-items: center;
        vertical-align: middle;
        margin-left: 4px;
        font-family: inherit;
      }

      /* Matches GitHub's [data-testid="repo-visibility-label"] Primer Label pill */
      .gh-repo-size-badge {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 20px;
        padding: 0 7px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 500;
        line-height: 1;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        border-radius: 9999px;
        cursor: pointer;
        user-select: none;
        vertical-align: middle;
        color: var(--fgColor-muted, var(--color-fg-muted, #656d76));
        background-color: transparent;
        border: 1px solid var(--borderColor-default, var(--color-border-default, #d0d7de));
        transition: background-color 0.12s cubic-bezier(0.33, 1, 0.68, 1),
                    border-color 0.12s cubic-bezier(0.33, 1, 0.68, 1),
                    color 0.12s cubic-bezier(0.33, 1, 0.68, 1);
      }

      .gh-repo-size-badge:hover,
      .gh-repo-size-badge[aria-expanded="true"] {
        color: var(--fgColor-default, var(--color-fg-default, #1f2328));
        background-color: var(--bgColor-muted, var(--color-canvas-subtle, rgba(175, 184, 193, 0.2)));
        border-color: var(--borderColor-emphasis, var(--color-border-emphasis, #8c959f));
      }

      /* Focus ring only for keyboard focus, like GitHub's buttons */
      .gh-repo-size-badge:focus:not(:focus-visible) {
        outline: none;
        box-shadow: none;
      }

      .gh-repo-size-badge.is-loading {
        opacity: 0.6;
      }

      .gh-repo-size-badge.is-error {
        color: var(--fgColor-danger, var(--color-danger-fg, #cf222e));
        border-color: var(--borderColor-danger-muted, var(--color-danger-muted, rgba(255, 129, 130, 0.4)));
      }

      .gh-repo-size-badge svg {
        width: 12px;
        height: 12px;
        flex-shrink: 0;
        fill: currentColor;
        opacity: 0.85;
      }

      .gh-repo-size-sub {
        opacity: 0.8;
        font-weight: 400;
      }

      .gh-repo-size-sep {
        opacity: 0.45;
        margin: 0 1px;
      }

      /* Popover: same overlay tokens as GitHub's "<> Code" menu */
      .gh-repo-size-popover {
        position: absolute;
        top: calc(100% + 4px);
        left: 0;
        z-index: 100;
        width: 400px;
        max-width: calc(100vw - 32px);
        border-radius: var(--borderRadius-large, 12px);
        font-family: var(--fontStack-sansSerif, -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif);
        font-size: 14px;
        font-weight: 400;
        line-height: 1.5;
        white-space: normal;
        color: var(--fgColor-default, #1f2328);
        background-color: var(--overlay-bgColor, var(--bgColor-default, #ffffff));
        box-shadow: var(--shadow-floating-small, 0 0 0 1px #d1d9e0, 0 6px 12px -3px rgba(37, 41, 46, 0.04), 0 6px 18px 0 rgba(37, 41, 46, 0.12));
      }

      .ghrs-section {
        padding: 16px;
      }

      .ghrs-section + .ghrs-section {
        border-top: 1px solid var(--borderColor-muted, #d1d9e0b3);
      }

      .gh-repo-size-popover .octicon {
        flex-shrink: 0;
        fill: currentColor;
        vertical-align: text-bottom;
      }

      /* "Latest commit   1.24 GB · 67,354 files" */
      .ghrs-summary {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        min-height: 28px;
      }

      .ghrs-summary-title {
        font-weight: 600;
        white-space: nowrap;
      }

      .ghrs-summary-val {
        display: inline-flex;
        align-items: center;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }

      .ghrs-dot {
        margin: 0 6px;
        font-size: 20px;
        font-weight: 700;
        line-height: 1;
        color: var(--fgColor-muted, #59636e);
      }

      .ghrs-flag {
        margin-left: 6px;
        font-size: 12px;
        color: var(--fgColor-attention, #9a6700);
        text-decoration: underline dotted;
        text-underline-offset: 3px;
      }

      /* Largest folders / files */
      .ghrs-group {
        margin-top: 12px;
      }

      .ghrs-group-title {
        padding-bottom: 4px;
        font-size: 12px;
        font-weight: 600;
        color: var(--fgColor-muted, #59636e);
      }

      .ghrs-item {
        display: flex;
        align-items: center;
        gap: 8px;
        height: 28px;
      }

      /* Same variable GitHub's file list uses: blue in light themes, grey in dark */
      .gh-repo-size-popover .ghrs-icon-folder {
        color: var(--treeViewItem-leadingVisual-iconColor-rest, var(--fgColor-muted, #59636e));
      }

      .ghrs-icon-file {
        color: var(--fgColor-muted, #59636e);
      }

      .ghrs-path {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        direction: rtl;
        text-align: left;
        color: var(--fgColor-default, #1f2328) !important;
      }

      .ghrs-path:hover {
        color: var(--fgColor-accent, #0969da) !important;
        text-decoration: underline;
      }

      .ghrs-size {
        flex-shrink: 0;
        font-size: 12px;
        font-variant-numeric: tabular-nums;
        color: var(--fgColor-muted, #59636e);
      }

      .ghrs-pct {
        display: inline-block;
        min-width: 34px;
        text-align: right;
      }

      .ghrs-notes {
        margin-top: 12px;
      }

      .ghrs-note {
        margin-top: 4px;
        font-size: 12px;
        color: var(--fgColor-muted, #59636e);
      }

      /* Shallow clone: mirrors the Clone section of the "<> Code" menu */
      .ghrs-heading {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 8px;
      }

      .ghrs-heading-title {
        flex: 1;
        font-weight: 600;
      }

      /* Matches the "Which remote URL should I use?" help icon */
      .ghrs-help {
        display: inline-flex;
        color: var(--fgColor-muted, #59636e);
        cursor: pointer;
      }

      .ghrs-help:hover,
      .ghrs-help:focus-visible {
        color: var(--fgColor-accent, #0969da);
        text-decoration: none;
      }

      /* Muted line under the field, like "Clone using the web URL." */
      .ghrs-desc {
        margin: 8px 0 0;
        font-size: 14px;
        color: var(--fgColor-muted, #59636e);
      }

      .ghrs-clone-row {
        display: flex;
        align-items: center;
      }

      .ghrs-input {
        flex: 1;
        min-width: 0;
        height: 32px;
        padding: 3px 12px;
        font-family: var(--fontStack-monospace, ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace);
        font-size: 12px;
        line-height: 20px;
        color: var(--fgColor-default, #1f2328);
        background-color: var(--bgColor-muted, #f6f8fa);
        border: 1px solid var(--borderColor-default, #d1d9e0);
        border-radius: var(--borderRadius-medium, 6px);
        box-shadow: var(--shadow-inset, inset 0 1px 0 0 #1f23280a);
        outline: none;
      }

      .ghrs-input:focus {
        border-color: var(--borderColor-accent-emphasis, #0969da);
        box-shadow: inset 0 0 0 1px var(--borderColor-accent-emphasis, #0969da);
      }

      /* Invisible IconButton (32px), like GitHub's copy-URL button */
      .ghrs-icon-btn {
        position: relative;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        width: 32px;
        height: 32px;
        margin-left: 4px;
        padding: 0;
        border: 1px solid transparent;
        border-radius: var(--borderRadius-medium, 6px);
        background: transparent;
        color: var(--fgColor-muted, #59636e);
        cursor: pointer;
      }

      .ghrs-icon-btn:hover {
        background-color: var(--control-transparent-bgColor-hover, #818b981a);
      }

      .ghrs-icon-btn:active {
        background-color: var(--control-transparent-bgColor-active, #818b9826);
      }

      .ghrs-icon-btn.is-copied {
        color: var(--fgColor-success, #1a7f37);
      }

      /* Small default Button, used for "Scan files" on huge repos */
      .ghrs-btn {
        position: relative;
        height: 28px;
        padding: 0 12px;
        font: inherit;
        font-size: 12px;
        font-weight: 500;
        border-radius: var(--borderRadius-medium, 6px);
        cursor: pointer;
        color: var(--button-default-fgColor-rest, var(--fgColor-default, #1f2328));
        background-color: var(--button-default-bgColor-rest, #f6f8fa);
        border: 1px solid var(--button-default-borderColor-rest, #d1d9e0);
        box-shadow: var(--button-default-shadow-resting, 0 1px 0 0 #1f23280a);
      }

      .ghrs-btn:hover {
        background-color: var(--button-default-bgColor-hover, #eff2f5);
      }

      /* GitHub-style tooltip (Primer TooltipV2 look) */
      [data-ghrs-tip] {
        position: relative;
      }

      [data-ghrs-tip]::after {
        content: attr(data-ghrs-tip);
        position: absolute;
        top: calc(100% + 6px);
        left: 50%;
        z-index: 101;
        width: max-content;
        max-width: 280px;
        padding: 4px 8px;
        border-radius: var(--borderRadius-medium, 6px);
        font-family: var(--fontStack-sansSerif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
        font-size: 12px;
        font-weight: 400;
        line-height: 1.5;
        text-align: left;
        white-space: pre-line;
        color: var(--tooltip-fgColor, var(--fgColor-onEmphasis, #ffffff));
        background-color: var(--tooltip-bgColor, var(--bgColor-emphasis, #25292e));
        pointer-events: none;
        opacity: 0;
        visibility: hidden;
        transform: translateX(-50%);
        transition: opacity 80ms ease-in;
      }

      [data-ghrs-tip-align="end"]::after {
        left: auto;
        right: 0;
        transform: none;
      }

      /* Left of the element, vertically centred (GitHub's help icon tooltip) */
      [data-ghrs-tip-align="west"]::after {
        top: 50%;
        left: auto;
        right: calc(100% + 6px);
        transform: translateY(-50%);
      }

      /* Above the element, right-aligned (GitHub's copy button tooltip) */
      [data-ghrs-tip-align="north"]::after {
        top: auto;
        bottom: calc(100% + 6px);
        left: auto;
        right: 0;
        transform: none;
      }

      [data-ghrs-tip]:hover::after,
      [data-ghrs-tip]:focus-visible::after {
        opacity: 1;
        visibility: visible;
        transition-delay: 200ms;
      }

      /* Hide the pill tooltip while its popover is open */
      .gh-repo-size-badge[aria-expanded="true"]::after {
        display: none;
      }

      /* Fallback settings modal header/actions (Tampermonkey / Violentmonkey) */
      .gh-repo-size-pop-hdr {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding-bottom: 8px;
        margin-bottom: 8px;
        border-bottom: 1px solid var(--borderColor-muted, var(--color-border-muted, #d8dee4));
        font-weight: 600;
      }

      .gh-repo-size-close {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        padding: 0;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: var(--fgColor-muted, var(--color-fg-muted, #656d76));
        cursor: pointer;
        font-size: 14px;
        line-height: 1;
      }

      .gh-repo-size-actions {
        display: flex;
        gap: 6px;
        margin-top: 10px;
        padding-top: 8px;
        border-top: 1px solid var(--borderColor-muted, var(--color-border-muted, #d8dee4));
      }

      .gh-repo-size-btn {
        display: inline-flex;
        align-items: center;
        height: 28px;
        padding: 0 10px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 500;
        border-radius: 6px;
        cursor: pointer;
        color: var(--button-default-fgColor-rest, var(--fgColor-default, #1f2328));
        background-color: var(--button-default-bgColor-rest, var(--bgColor-muted, #f6f8fa));
        border: 1px solid var(--button-default-borderColor-rest, var(--borderColor-default, #d0d7de));
      }

      /* Tampermonkey fallback settings modal (used only when CAT_userConfig is absent) */
      .gh-repo-size-backdrop {
        position: fixed;
        inset: 0;
        z-index: 9999;
        display: flex;
        align-items: center;
        justify-content: center;
        background: rgba(27, 31, 36, 0.5);
      }

      .gh-repo-size-modal {
        width: 360px;
        max-width: calc(100vw - 32px);
        padding: 16px;
        border-radius: 12px;
        font-family: var(--fontStack-sansSerif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
        font-size: 12px;
        color: var(--fgColor-default, var(--color-fg-default, #1f2328));
        background-color: var(--overlay-bgColor, var(--bgColor-default, #ffffff));
        border: 1px solid var(--borderColor-default, var(--color-border-default, #d0d7de));
        box-shadow: var(--shadow-floating-medium, 0 8px 24px rgba(140, 149, 159, 0.2));
      }

      .gh-repo-size-field {
        display: flex;
        flex-direction: column;
        gap: 4px;
        margin-bottom: 10px;
      }

      .gh-repo-size-field label {
        font-weight: 600;
      }

      .gh-repo-size-field input[type="text"],
      .gh-repo-size-field input[type="password"],
      .gh-repo-size-field input[type="number"] {
        height: 28px;
        padding: 0 8px;
        border-radius: 6px;
        font-size: 12px;
        color: var(--fgColor-default, #1f2328);
        background: var(--bgColor-inset, var(--bgColor-default, #ffffff));
        border: 1px solid var(--borderColor-default, #d0d7de);
      }

      .gh-repo-size-check {
        display: flex;
        align-items: center;
        gap: 6px;
        margin-bottom: 8px;
      }
    `)
  }

  function handleOutsidePopoverClick(event) {
    if (activePopover && !activePopover.pop.contains(event.target)) {
      closePopover()
    }
  }

  function closePopover() {
    if (!activePopover) return
    activePopover.pop.remove()
    activePopover.badge.setAttribute('aria-expanded', 'false')
    document.removeEventListener('click', handleOutsidePopoverClick)
    document.removeEventListener('keydown', handlePopoverKeydown)
    activePopover = null
  }

  function openSettingsInterface() {
    if (typeof CAT_userConfig === 'function') {
      CAT_userConfig()
      return
    }
    openFallbackSettingsModal()
  }

  /**
   * Minimal GitHub-styled settings dialog for userscript managers without
   * ScriptCat's `CAT_userConfig` UI (e.g. Tampermonkey / Violentmonkey).
   */
  function openFallbackSettingsModal() {
    if (activeModal) {
      activeModal.remove()
      activeModal = null
    }

    const config = getConfig()
    const backdrop = document.createElement('div')
    backdrop.className = 'gh-repo-size-backdrop'
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        backdrop.remove()
        activeModal = null
      }
    })

    const modal = document.createElement('div')
    modal.className = 'gh-repo-size-modal'

    const hdr = document.createElement('div')
    hdr.className = 'gh-repo-size-pop-hdr'
    const title = document.createElement('span')
    title.textContent = 'GitHub Repo Size Settings'
    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'gh-repo-size-close'
    closeBtn.textContent = '×'
    closeBtn.addEventListener('click', () => {
      backdrop.remove()
      activeModal = null
    })
    hdr.append(title, closeBtn)

    // [token disabled]
    // const tokenField = document.createElement('div')
    // tokenField.className = 'gh-repo-size-field'
    // const tokenLabel = document.createElement('label')
    // tokenLabel.textContent = 'GitHub Access Token (optional)'
    // const tokenInput = document.createElement('input')
    // tokenInput.type = 'password'
    // tokenInput.value = config.githubToken
    // tokenInput.placeholder = 'ghp_... (only sent to api.github.com)'
    // tokenField.append(tokenLabel, tokenInput)

    const ttlField = document.createElement('div')
    ttlField.className = 'gh-repo-size-field'
    const ttlLabel = document.createElement('label')
    ttlLabel.textContent = 'Remember sizes for (hours)'
    const ttlInput = document.createElement('input')
    ttlInput.type = 'number'
    ttlInput.min = '0'
    ttlInput.max = '168'
    ttlInput.value = String(Math.round(config.cacheTtlMs / 3600000))
    ttlField.append(ttlLabel, ttlInput)


    const extrasRow = document.createElement('label')
    extrasRow.className = 'gh-repo-size-check'
    const extrasCheck = document.createElement('input')
    extrasCheck.type = 'checkbox'
    extrasCheck.checked = config.checkExtras
    extrasRow.append(extrasCheck, document.createTextNode('Check for LFS, submodules and release files'))

    const actions = document.createElement('div')
    actions.className = 'gh-repo-size-actions'
    const saveBtn = document.createElement('button')
    saveBtn.type = 'button'
    saveBtn.className = 'gh-repo-size-btn'
    saveBtn.textContent = 'Save'
    saveBtn.addEventListener('click', () => {
      const nextTtl = Math.min(168, Math.max(0, Number(ttlInput.value) || 0))
      // [token disabled] GM_setValue('token.githubToken', tokenInput.value.trim())
      GM_setValue('general.cacheTtlHours', nextTtl)
      GM_setValue('general.checkExtras', extrasCheck.checked)
      backdrop.remove()
      activeModal = null
      scheduleUpdate(true)
    })

    actions.appendChild(saveBtn)
    modal.append(hdr, ttlField, extrasRow, actions)
    backdrop.appendChild(modal)
    document.body.appendChild(backdrop)
    activeModal = backdrop
  }

  // Octicons copied from github.com so the popover matches GitHub's own UI.
  const OCTICON_PATHS = Object.freeze({
    copy: ['M0 6.75C0 5.784.784 5 1.75 5h1.5a.75.75 0 0 1 0 1.5h-1.5a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-1.5a.75.75 0 0 1 1.5 0v1.5A1.75 1.75 0 0 1 9.25 16h-7.5A1.75 1.75 0 0 1 0 14.25Z', 'M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0 1 14.25 11h-7.5A1.75 1.75 0 0 1 5 9.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z'],
    check: ['M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0Z'],
    terminal: ['M0 2.75C0 1.784.784 1 1.75 1h12.5c.966 0 1.75.784 1.75 1.75v10.5A1.75 1.75 0 0 1 14.25 15H1.75A1.75 1.75 0 0 1 0 13.25Zm1.75-.25a.25.25 0 0 0-.25.25v10.5c0 .138.112.25.25.25h12.5a.25.25 0 0 0 .25-.25V2.75a.25.25 0 0 0-.25-.25ZM7.25 8a.749.749 0 0 1-.22.53l-2.25 2.25a.749.749 0 0 1-1.275-.326.749.749 0 0 1 .215-.734L5.44 8 3.72 6.28a.749.749 0 0 1 .326-1.275.749.749 0 0 1 .734.215l2.25 2.25c.141.14.22.331.22.53Zm1.5 1.5h3a.75.75 0 0 1 0 1.5h-3a.75.75 0 0 1 0-1.5Z'],
    question: ['M0 8a8 8 0 1 1 16 0A8 8 0 0 1 0 8Zm8-6.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM6.92 6.085h.001a.749.749 0 1 1-1.342-.67c.169-.339.436-.701.849-.977C6.845 4.16 7.369 4 8 4a2.756 2.756 0 0 1 1.637.525c.503.377.863.965.863 1.725 0 .448-.115.83-.329 1.15-.205.307-.47.513-.692.662-.109.072-.22.138-.313.195l-.006.004a6.24 6.24 0 0 0-.26.16.952.952 0 0 0-.276.245.75.75 0 0 1-1.248-.832c.184-.264.42-.489.692-.661.103-.067.207-.132.313-.195l.007-.004c.1-.061.182-.11.258-.161a.969.969 0 0 0 .277-.245C8.96 6.514 9 6.427 9 6.25a.612.612 0 0 0-.262-.525A1.27 1.27 0 0 0 8 5.5c-.369 0-.595.09-.74.187a1.01 1.01 0 0 0-.34.398ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z'],
    folder: ['M1.75 1A1.75 1.75 0 0 0 0 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0 0 16 13.25v-8.5A1.75 1.75 0 0 0 14.25 3H7.5a.25.25 0 0 1-.2-.1l-.9-1.2C6.07 1.26 5.55 1 5 1H1.75Z'],
    file: ['M2 1.75C2 .784 2.784 0 3.75 0h6.586c.464 0 .909.184 1.237.513l2.914 2.914c.329.328.513.773.513 1.237v9.586A1.75 1.75 0 0 1 13.25 16h-9.5A1.75 1.75 0 0 1 2 14.25Zm1.75-.25a.25.25 0 0 0-.25.25v12.5c0 .138.112.25.25.25h9.5a.25.25 0 0 0 .25-.25V6h-2.75A1.75 1.75 0 0 1 9 4.25V1.5Zm6.75.062V4.25c0 .138.112.25.25.25h2.688l-.011-.013-2.914-2.914-.013-.011Z'],
  })

  /**
   * Builds a 16x16 octicon SVG element.
   *
   * @param {keyof typeof OCTICON_PATHS} name
   * @returns {SVGSVGElement}
   */
  function octicon(name) {
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg')
    svg.setAttribute('viewBox', '0 0 16 16')
    svg.setAttribute('width', '16')
    svg.setAttribute('height', '16')
    svg.setAttribute('aria-hidden', 'true')
    svg.setAttribute('class', `octicon octicon-${name}`)
    for (const d of OCTICON_PATHS[name]) {
      const path = document.createElementNS(ns, 'path')
      path.setAttribute('d', d)
      svg.appendChild(path)
    }
    return svg
  }

  /**
   * Creates an element with a class and optional text.
   *
   * @param {string} tag
   * @param {string} className
   * @param {string} [text]
   * @returns {HTMLElement}
   */
  function el(tag, className, text) {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (text != null) node.textContent = text
    return node
  }

  /**
   * Attaches a GitHub-style tooltip (CSS-only, see `[data-ghrs-tip]`).
   *
   * @param {HTMLElement} node
   * @param {string} text
   * @param {'center'|'end'} [align]
   */
  function setTip(node, text, align = 'center') {
    node.dataset.ghrsTip = text
    node.dataset.ghrsTipAlign = align
  }

  /**
   * Copies text with GM_setClipboard, falling back to the async Clipboard API.
   *
   * @param {string} text
   * @returns {Promise<boolean>}
   */
  async function copyText(text) {
    try {
      if (typeof GM_setClipboard === 'function') {
        GM_setClipboard(text, 'text')
        return true
      }
      await navigator.clipboard.writeText(text)
      return true
    }
    catch {
      return false
    }
  }

  // Wording follows GitHub's UI and docs: short, sentence case, second person.
  const SHALLOW_CLONE_TIP = 'A shallow clone downloads only the latest commit, so it\'s smaller and faster. '
    + 'You can still commit, push, and pull as usual.\n\n'
    + 'To get the full history later, run:\ngit fetch --unshallow'
  const SHALLOW_CLONE_DOCS = 'https://git-scm.com/docs/git-clone#Documentation/git-clone.txt---depthdepth'

  /**
   * Builds the "Shallow clone" section, laid out like the Clone section of
   * GitHub's "<> Code" menu: terminal icon + title + help icon, then a
   * read-only command field with a copy icon button.
   *
   * @param {string} owner
   * @param {string} repo
   * @returns {HTMLElement}
   */
  function buildCloneSection(owner, repo) {
    const command = `git clone --depth 1 https://github.com/${owner}/${repo}.git`
    const section = el('div', 'ghrs-section')

    const heading = el('div', 'ghrs-heading')
    const title = el('span', 'ghrs-heading-title', 'Shallow clone')
    const help = el('a', 'ghrs-help')
    help.href = SHALLOW_CLONE_DOCS
    help.target = '_blank'
    help.rel = 'noopener noreferrer'
    help.setAttribute('aria-label', 'What is a shallow clone?')
    help.appendChild(octicon('question'))
    setTip(help, SHALLOW_CLONE_TIP, 'west')
    heading.append(octicon('terminal'), title, help)

    const row = el('div', 'ghrs-clone-row')
    const input = el('input', 'ghrs-input')
    input.type = 'text'
    input.readOnly = true
    input.value = command
    input.setAttribute('aria-label', 'Shallow clone command')
    input.addEventListener('focus', () => input.select())

    const copyBtn = el('button', 'ghrs-icon-btn')
    copyBtn.type = 'button'
    copyBtn.setAttribute('aria-label', 'Copy clone command to clipboard')
    copyBtn.appendChild(octicon('copy'))
    setTip(copyBtn, 'Copy clone command to clipboard', 'north')
    copyBtn.addEventListener('click', async () => {
      const ok = await copyText(command)
      copyBtn.replaceChildren(octicon(ok ? 'check' : 'copy'))
      copyBtn.classList.toggle('is-copied', ok)
      setTip(copyBtn, ok ? 'Copied!' : 'Couldn\'t copy', 'north')
      setTimeout(() => {
        copyBtn.replaceChildren(octicon('copy'))
        copyBtn.classList.remove('is-copied')
        setTip(copyBtn, 'Copy clone command to clipboard', 'north')
      }, 2000)
    })

    row.append(input, copyBtn)
    section.append(heading, row, el('p', 'ghrs-desc', 'Clone the latest commit only, without history.'))
    return section
  }

  /**
   * Renders one "Largest folders/files" list with links into the repo.
   *
   * @param {string} title
   * @param {'folder'|'file'} icon
   * @param {Array<{path: string, bytes: number}>} items
   * @param {number} totalBytes
   * @param {(path: string) => string} hrefFor
   * @returns {HTMLElement|null}
   */
  function buildLargestList(title, icon, items, totalBytes, hrefFor) {
    if (!items.length) return null
    const group = el('div', 'ghrs-group')
    group.appendChild(el('div', 'ghrs-group-title', title))

    for (const item of items) {
      const row = el('div', 'ghrs-item')
      const iconEl = octicon(icon)
      iconEl.classList.add(`ghrs-icon-${icon}`)
      const link = el('a', 'ghrs-path', item.path)
      link.href = hrefFor(item.path)
      link.title = item.path
      const pct = totalBytes > 0 ? Math.round((item.bytes / totalBytes) * 100) : null
      const size = el('span', 'ghrs-size', formatKiB(item.bytes / 1024))
      if (pct != null) size.appendChild(el('span', 'ghrs-pct', `${pct}%`))
      row.append(iconEl, link, size)
      group.appendChild(row)
    }
    return group
  }

  /**
   * Builds the "Latest commit  1.24 GB · 67,354 files" summary line.
   *
   * @param {string} valueText - Shown on the right; '' for none.
   * @param {object} [opts]
   * @param {number} [opts.files]
   * @param {string} [opts.flag] - Small muted word after the value (e.g. "partial").
   * @param {string} [opts.tip]
   * @returns {HTMLElement}
   */
  function buildSummary(valueText, { files = null, flag = '', tip = '' } = {}) {
    const summary = el('div', 'ghrs-summary')
    summary.appendChild(el('span', 'ghrs-summary-title', 'Latest commit'))
    const value = el('span', 'ghrs-summary-val', valueText)
    if (files != null) {
      value.append(el('span', 'ghrs-dot', '·'), document.createTextNode(`${files.toLocaleString()} files`))
    }
    if (flag) value.appendChild(el('span', 'ghrs-flag', flag))
    if (tip) setTip(value, tip, 'end')
    summary.appendChild(value)
    return summary
  }

  /**
   * Human-readable explanation of the Latest commit number, used as tooltip.
   *
   * @param {{fileCount: number, truncated: boolean}} bd
   * @returns {string}
   */
  function breakdownTip(bd) {
    const files = bd.fileCount.toLocaleString()
    if (bd.truncated) {
      return `This repository has too many files to list at once, so only ${files} files were counted. `
        + 'The actual size may be larger.\n\n'
        + 'When all files are counted, this label isn\'t shown.'
    }
    return `Total size of the ${files} files in the latest commit. This is about what a shallow clone downloads.`
  }

  /**
   * Fills the summary + largest folders/files area. Uses the cached breakdown
   * when present, otherwise spends one GitHub API request and caches it.
   *
   * @param {HTMLElement} container
   * @param {string} owner
   * @param {string} repo
   * @param {object} currentResult
   * @param {boolean} [manual] - True when the user clicked Scan on a huge repo.
   */
  async function renderBreakdown(container, owner, repo, currentResult, manual = false) {
    const repoKey = `${owner}/${repo}`.toLowerCase()
    const base = `https://github.com/${owner}/${repo}`
    const encodePath = path => path.split('/').map(encodeURIComponent).join('/')

    const draw = (bd) => {
      container.replaceChildren(buildSummary(formatKiB(bd.totalBytes / 1024), {
        files: bd.fileCount,
        flag: bd.truncated ? 'partial' : '',
        tip: breakdownTip(bd),
      }))
      const folders = buildLargestList('Largest folders', 'folder', bd.topFolders, bd.totalBytes, p => `${base}/tree/HEAD/${encodePath(p)}`)
      const files = buildLargestList('Largest files', 'file', bd.topFiles, bd.totalBytes, p => `${base}/blob/HEAD/${encodePath(p)}`)
      if (folders) container.appendChild(folders)
      if (files) container.appendChild(files)
    }

    if (currentResult.breakdown) {
      draw(currentResult.breakdown)
      return
    }

    // Huge repos (e.g. torvalds/linux) return a 20+ MB file list; scan on demand only.
    if (!manual && currentResult.kib > BREAKDOWN_AUTO_MAX_KIB) {
      const summary = buildSummary('')
      const scanBtn = el('button', 'ghrs-btn', 'Scan files')
      scanBtn.type = 'button'
      setTip(scanBtn, 'This repository is very large. Scanning downloads about 20 MB and can take up to 20 seconds.', 'end')
      scanBtn.addEventListener('click', () => renderBreakdown(container, owner, repo, currentResult, true))
      summary.querySelector('.ghrs-summary-val').appendChild(scanBtn)
      container.replaceChildren(summary)
      return
    }

    container.replaceChildren(buildSummary('Scanning files…'))
    try {
      const bd = await fetchTreeBreakdown(owner, repo)
      currentResult.breakdown = bd
      patchCachedResult(repoKey, { breakdown: bd })
      if (container.isConnected) draw(bd)
    }
    catch (err) {
      if (!container.isConnected) return
      let message = err.message
      const resetAt = ensureRateLimitLoaded().unauth?.resetAt
      if (err.code === ERROR_CODES.RATE_LIMIT && resetAt) {
        message = `GitHub API rate limit reached. Try again after ${new Date(resetAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
      }
      container.replaceChildren(buildSummary('Unavailable', { tip: message }))
      container.appendChild(el('div', 'ghrs-note', message))
    }
  }

  /**
   * Muted one-line notes for storage GitHub does not count in the repo size.
   *
   * @param {object|null} ex
   * @returns {HTMLElement|null}
   */
  function buildExtrasNotes(ex) {
    const notes = []
    if (ex?.hasLfs) notes.push('Git LFS files aren\'t included in the size.')
    if (ex?.submoduleCount > 0) notes.push(`${ex.submoduleCount} submodule${ex.submoduleCount > 1 ? 's aren\'t' : ' isn\'t'} included in the size.`)
    if (ex?.releaseAssetsText) notes.push(`Release ${ex.releaseTag} assets: ${ex.releaseAssetsText} (${ex.releaseAssetCount} files)`)
    if (!notes.length) return null
    const box = el('div', 'ghrs-notes')
    for (const n of notes) box.appendChild(el('div', 'ghrs-note', n))
    return box
  }

  function handlePopoverKeydown(event) {
    if (event.key === 'Escape') closePopover()
  }

  function openPopover(wrap, badge, owner, repo, isPrivate, currentResult) {
    if (activePopover && activePopover.wrap === wrap) {
      closePopover()
      return
    }
    closePopover()

    const pop = el('div', 'gh-repo-size-popover')
    pop.setAttribute('role', 'dialog')
    pop.setAttribute('aria-label', 'Repository size details')
    pop.addEventListener('click', e => e.stopPropagation())

    const sizeSection = el('div', 'ghrs-section')
    const breakdownBox = el('div', 'ghrs-breakdown')
    sizeSection.appendChild(breakdownBox)

    if (!currentResult || currentResult.error) {
      const message = currentResult?.error || 'Size couldn\'t be loaded.'
      breakdownBox.replaceChildren(buildSummary('Unavailable', { tip: message }), el('div', 'ghrs-note', message))
    }
    else if (isPrivate || currentResult.method === 'session') {
      // The Trees API cannot read private repos without a token ([token disabled]).
      const tip = 'File sizes come from the GitHub API, which can\'t read private repositories without a token.'
      breakdownBox.replaceChildren(buildSummary('Unavailable', { tip }), el('div', 'ghrs-note', 'File sizes aren\'t available for private repositories.'))
    }
    else {
      renderBreakdown(breakdownBox, owner, repo, currentResult)
    }

    const extras = buildExtrasNotes(currentResult?.extras)
    if (extras) sizeSection.appendChild(extras)

    // If sidebar release links hydrated after initial load, fetch release assets lazily on open.
    const ex = currentResult?.extras
    if (ex && !ex.releaseTag && detectLatestReleaseTagFromPage(owner, repo)) {
      fetchExtras(owner, repo).then((fresh) => {
        if (!fresh.releaseAssetsText || !pop.isConnected) return
        currentResult.extras = fresh
        sizeSection.querySelector('.ghrs-notes')?.remove()
        const notes = buildExtrasNotes(fresh)
        if (notes) sizeSection.appendChild(notes)
      }).catch(() => {})
    }

    pop.append(sizeSection, buildCloneSection(owner, repo))

    wrap.appendChild(pop)
    badge.setAttribute('aria-expanded', 'true')
    activePopover = { wrap, badge, pop }
    // Attach outside-click / Escape handlers only while a popover is open.
    document.addEventListener('click', handleOutsidePopoverClick)
    document.addEventListener('keydown', handlePopoverKeydown)
  }

  function getOrCreateBadgeElements(container) {
    const target = container.querySelector(SELECTORS.innerFlexRow) || container
    let wrap = target.querySelector(SELECTORS.badgeWrap)
    if (!wrap) {
      wrap = document.createElement('span')
      wrap.className = 'gh-repo-size-wrap'
      const badge = document.createElement('button')
      badge.type = 'button'
      badge.className = 'gh-repo-size-badge'
      badge.setAttribute('aria-expanded', 'false')
      wrap.appendChild(badge)
      target.appendChild(wrap)
    }
    const badge = wrap.querySelector(SELECTORS.badgeButton)
    activeBadgeRef = badge
    return { wrap, badge }
  }

  function renderBadgeContent(badge, { mainText, subText = '', loading = false, error = false, title = '' }) {
    badge.classList.toggle('is-loading', loading)
    badge.classList.toggle('is-error', error)
    badge.removeAttribute('title')
    if (title) setTip(badge, title)
    else delete badge.dataset.ghrsTip
    badge.innerHTML = OCTICON_DATABASE

    const mainSpan = document.createElement('span')
    mainSpan.textContent = mainText
    badge.appendChild(mainSpan)

    if (subText) {
      const sep = document.createElement('span')
      sep.className = 'gh-repo-size-sep'
      sep.textContent = '·'
      const subSpan = document.createElement('span')
      subSpan.className = 'gh-repo-size-sub'
      subSpan.textContent = subText
      badge.append(sep, subSpan)
    }
  }

  /**
   * Resolves and renders the badge for the given repository, preventing
   * redundant DOM mutations and duplicate requests across React header swaps.
   *
   * @param {string} owner
   * @param {string} repo
   * @param {boolean} [forceRefresh]
   */
  async function loadAndRender(owner, repo, forceRefresh = false) {
    const container = document.querySelector(SELECTORS.repoHeader)
    if (!container) return

    const repoKey = `${owner}/${repo}`.toLowerCase()
    const isPrivate = isPrivateRepo(container)
    const { wrap, badge } = getOrCreateBadgeElements(container)

    if (!forceRefresh && badge.dataset.repoKey === repoKey && (badge.dataset.loaded === '1' || badge.dataset.loading === '1')) {
      return
    }

    // Track the latest logical render so concurrent triggers during React DOM
    // hydration do not emit duplicate completion logs.
    const renderStamp = `${repoKey}:${Date.now()}:${Math.random()}`
    activeRenderKey = renderStamp

    badge.dataset.repoKey = repoKey
    badge.dataset.loaded = '0'
    badge.dataset.loading = '1'

    let latestResult = null
    badge.onclick = (e) => {
      e.preventDefault()
      e.stopPropagation()
      openPopover(wrap, badge, owner, repo, isPrivate, latestResult)
    }

    renderBadgeContent(badge, { mainText: '…', loading: true, title: 'Fetching repository size…' })

    try {
      const result = await resolveRepoData(owner, repo, { isPrivate, forceRefresh })
      latestResult = result

      // Re-locate container in case GitHub Turbo/React replaced the header node while fetching.
      const liveContainer = document.querySelector(SELECTORS.repoHeader)
      if (!liveContainer) return
      const liveEls = getOrCreateBadgeElements(liveContainer)
      if (liveEls.badge.dataset.repoKey && liveEls.badge.dataset.repoKey !== repoKey) return

      liveEls.badge.dataset.repoKey = repoKey
      liveEls.badge.dataset.loading = '0'
      liveEls.badge.dataset.loaded = '1'
      liveEls.badge.onclick = (e) => {
        e.preventDefault()
        e.stopPropagation()
        openPopover(liveEls.wrap, liveEls.badge, owner, repo, isPrivate, latestResult)
      }

      const subParts = []
      if (result.extras?.hasLfs) subParts.push('+LFS')
      if (result.extras?.submoduleCount > 0) subParts.push(`+${result.extras.submoduleCount} sub`)

      // e.g. "6.20 GB fetched in 1.54 s using GitHub API"
      let mainText = result.text
      const tip = [`${result.text} fetched in ${formatDuration(result.fetchMs)} using ${result.source}`]
      if (result.fallbackReason) tip.push(`(${result.fallbackReason}, so Shields.io was used)`)

      // A size of 0 almost always means GitHub has not calculated it yet (it does
      // so in the background a while after a push). Show the latest commit's size.
      if (result.kib === 0) {
        const pending = 'GitHub hasn\'t calculated this repository\'s size yet. This can take a few minutes after a push.'
        if (isPrivate || result.method === 'session') {
          mainText = 'Size pending'
          tip.splice(0, tip.length, pending)
        }
        else {
          try {
            const bd = result.breakdown || await fetchTreeBreakdown(owner, repo, { fresh: true })
            result.breakdown = bd
            patchCachedResult(repoKey, { breakdown: bd })
            mainText = `~${formatKiB(bd.totalBytes / 1024)}`
            tip.splice(0, tip.length, `${pending} Showing the size of the latest commit.`)
          }
          catch (treeErr) {
            if (treeErr.status === 409) {
              mainText = 'Empty'
              tip.splice(0, tip.length, 'This repository is empty.')
            }
            else {
              mainText = 'Size pending'
              tip.splice(0, tip.length, pending)
            }
          }
        }
      }

      renderBadgeContent(liveEls.badge, {
        mainText,
        title: tip.join('\n'),
      })

      if (activeRenderKey === renderStamp) {
        logInfo(`${repoKey}: ${result.text}${subParts.length ? ` (${subParts.join(', ')})` : ''} [${result.source}]`)
      }
    }
    catch (err) {
      latestResult = { error: err.message }
      const liveContainer = document.querySelector(SELECTORS.repoHeader)
      if (!liveContainer) return
      const liveEls = getOrCreateBadgeElements(liveContainer)
      if (liveEls.badge.dataset.repoKey && liveEls.badge.dataset.repoKey !== repoKey) return

      liveEls.badge.dataset.repoKey = repoKey
      liveEls.badge.dataset.loading = '0'
      liveEls.badge.onclick = (e) => {
        e.preventDefault()
        e.stopPropagation()
        openPopover(liveEls.wrap, liveEls.badge, owner, repo, isPrivate, latestResult)
      }

      const label = err.code === ERROR_CODES.AUTH_REQUIRED || (isPrivate && err.code === ERROR_CODES.NOT_FOUND) ? 'Private' : 'Size N/A'
      renderBadgeContent(liveEls.badge, {
        mainText: label,
        error: true,
        title: err.message,
      })

      if (activeRenderKey === renderStamp) {
        logWarn(`${repoKey} failed (${err.code || 'ERROR'}):`, err.message)
      }
    }
  }

  // =========================================================================
  // 12. Event Listeners and Navigation Handling
  // =========================================================================

  let debounceTimer = null

  /**
   * Coalesces rapid SPA navigation events and DOM mutations before resolving.
   *
   * @param {boolean} [forceRefresh]
   */
  function scheduleUpdate(forceRefresh = false) {
    clearTimeout(debounceTimer)
    debounceTimer = setTimeout(() => {
      const repoInfo = parseRepoFromUrl()
      if (!repoInfo) {
        closePopover()
        return
      }
      loadAndRender(repoInfo.owner, repoInfo.repo, forceRefresh)
    }, DEBOUNCE_MS)
  }

  /**
   * Attaches SPA route listeners, a fast-pathed MutationObserver for header
   * replacements, and cross-tab/settings value listeners.
   */
  function registerEventHandlers() {
    window.addEventListener('urlchange', () => {
      closePopover()
      scheduleUpdate(false)
    })
    document.addEventListener('turbo:load', () => scheduleUpdate(false))
    document.addEventListener('turbo:render', () => scheduleUpdate(false))
    document.addEventListener('pjax:end', () => scheduleUpdate(false))
    window.addEventListener('popstate', () => scheduleUpdate(false))

    // Fast-path guard avoids querying the DOM on the vast majority of unrelated
    // GitHub mutations (hovercards, tooltips, comments, code scrolling).
    const observer = new MutationObserver(() => {
      const repoInfo = parseRepoFromUrl()
      if (!repoInfo) return
      if (activeBadgeRef && activeBadgeRef.isConnected && activeBadgeRef.dataset.repoKey === repoInfo.key) {
        return
      }
      const container = document.querySelector(SELECTORS.repoHeader)
      if (container && !container.querySelector(SELECTORS.badgeWrap)) {
        scheduleUpdate(false)
      }
    })

    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true })
    }

    if (typeof GM_addValueChangeListener === 'function') {
      for (const key of ['general.checkExtras' /* [token disabled] , 'token.githubToken' */]) {
        GM_addValueChangeListener(key, () => scheduleUpdate(true))
      }
      GM_addValueChangeListener(CACHE_KEY, (_name, _oldVal, newVal, remote) => {
        if (remote) {
          memoryCache = newVal ? JSON.parse(newVal) : {}
        }
      })
    }
  }

  // =========================================================================
  // 13. Initialization
  // =========================================================================

  function registerMenuCommands() {
    GM_registerMenuCommand('Open Settings', openSettingsInterface)

    GM_registerMenuCommand('Refresh Current Repo Size', () => {
      const repoInfo = parseRepoFromUrl()
      if (repoInfo) loadAndRender(repoInfo.owner, repoInfo.repo, true)
    })

    GM_registerMenuCommand('Clear Repo Size Cache', () => {
      clearAllCaches()
      const repoInfo = parseRepoFromUrl()
      if (repoInfo) loadAndRender(repoInfo.owner, repoInfo.repo, true)
    })
  }

  function init() {
    injectStyles()
    registerMenuCommands()
    registerEventHandlers()
    scheduleUpdate(false)
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true })
  }
  else {
    init()
  }
})()
