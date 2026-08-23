# Lighthouse Remediation — Spec

**Date:** 2026-08-23
**Branch:** `fix/lighthouse-a11y-seo-and-ga4`
**Plan:** [`2026-08-23-lighthouse-remediation-plan.md`](./2026-08-23-lighthouse-remediation-plan.md)

---

## 1. Context

A Lighthouse audit of the live site (2026-08-22) returned:

| Page | Form | Perf | A11y | Best Practices | SEO |
|---|---|---:|---:|---:|---:|
| Homepage | mobile | 86 | 82 | 73 | 92 |
| Homepage | desktop | 98 | 74 | 73 | 92 |
| Post | mobile | 74 | 93 | 73 | 100 |
| Category | mobile | 72 | 89 | 73 | 100 |

Investigation traced the failures to seven defects, plus one latent bug found
only after the others were cleared. None of them are covered by an automated
test today: the repo has no test directory, and the one CI validation step
(`htmlproofer` in `.github/workflows/ci.yml`) is marked `continue-on-error: true`
and therefore cannot fail a build.

**This spec's purpose is not only to fix the defects but to make each one
permanently un-reintroducible.** Every requirement below is expressed as an
executable assertion.

## 2. Goals

- Every defect below is caught by a test that fails against the pre-fix code.
- Tests run in CI as a blocking gate.
- No new runtime dependencies shipped to visitors.
- No reintroduction of npm/Node as a *build* dependency (reversing `#132`).

## 3. Non-goals

Explicitly deferred; tracked but out of scope here:

- Self-hosting post images (would fix `third-party-cookies`, post BP 77 → 100)
- Touch-target sizing on category chips (post A11y 96 → 100)
- Sitemap correctness (lists CSS/JSON assets as pages; duplicate entries)
- Google Search Console verification
- Deleting the stale remote `master` branch
- Performance/LCP work

## 4. Requirements

Each requirement has an ID, a rationale, and an acceptance criterion stated as
an assertion. `SITE` denotes a production build (`JEKYLL_ENV=production`).

---

### R1 — Text colour must meet WCAG AA contrast

**Defect.** `_sass/_theme.scss` defines `$terminal-dim: #4a4a4a`, used in 32
places, against `$terminal-card-bg: #0d0d0d`. That pair is **2.19:1**; WCAG AA
requires **4.5:1** for text below ~18pt. `_sass/_footer.scss` compounded it with
`rgba($terminal-dim, 0.6)` → **1.51:1** for `.footer-sys`.

**Acceptance criteria.**

- `contrast_ratio("#4a4a4a", "#0d0d0d")` returns `2.19` — proves the helper is
  calibrated against the value Lighthouse independently reported.
- The colour compiled for `.footer-sys` in `SITE/assets/css/styles.css` has a
  contrast ratio ≥ 4.5 against `#0d0d0d`.
- `styles.css` contains no occurrence of `4a4a4a`.

**Note.** `assets/css/main.css` is a stale 2020 artifact committed to the repo
and not loaded by any page. Tests must assert against `styles.css`, which is
what `_includes/head.html` actually links.

---

### R2 — Every image carries an `alt` attribute

**Defect.** The six `<img>` tags in `_layouts/home.html` and six in
`_includes/recommendation.html` / `_includes/modal.html` had no `alt`.

**Acceptance criterion.** For every `.html` file in `SITE`, every `<img>`
element has an `alt` attribute. Presence is required; emptiness is permitted
(`alt=""` is the correct value for a decorative image).

---

### R3 — Every link has an accessible name

**Defect.** `<a class="cover">` on the homepage wrapped an unlabelled image and
contained no text, so it had *no accessible name at all*. Lighthouse flagged all
11 post cards under `link-name`. This is distinct from R2: adding `alt=""` would
satisfy R2 while leaving the link nameless.

**Acceptance criterion.** For every `<a href>` in `SITE`, at least one holds:

- it has non-whitespace text content, or
- it has a non-empty `aria-label` / `title`, or
- it contains an `<img>` with a non-empty `alt`

Note: icon-only links in this codebase are named by a `title` attribute on the
anchor (e.g. `title="LinkedIn"`). No `<svg>` in the repo carries an accessible
name — there is no `<title>` in any of the 16 symbol definitions and no
`aria-label` — so an SVG must never be treated as naming its link.

---

### R4 — Repo tooling is not published

**Defect.** `_config.yml`'s `exclude:` list was the theme's original and had not
kept pace with files added since. Verified live on 2026-08-22:
`/CLAUDE.md` → 200, `/scripts/new-post.sh` → 200, `/jekflix.gemspec` → 200,
`/admin/` → 200.

**Acceptance criteria.**

- None of these paths exist in `SITE`: `CLAUDE.md`, `scripts/`, `docs/`,
  `jekflix.gemspec`, `admin/`, `test/`, `Rakefile`.
- No file anywhere in `SITE` has a `.rb` extension. A hardcoded path list cannot
  catch tooling added later; this criterion generalises it. Added after this
  plan's own `test/` directory and `Rakefile` were found being published — the
  remediation had reintroduced the very defect R4 exists to prevent.

**Note.** `.github/` and `.claude/` need no entry — Jekyll skips dot-directories
by default. Confirmed by inspecting build output.

---

### R5 — No dead Netlify CMS assets

**Defect.** `_includes/footer.html` loaded
`https://identity.netlify.com/v1/netlify-identity-widget.js` on **every page**,
and `_layouts/main.html` carried a `netlifyIdentity` login redirect. Neither can
function: `admin/config.yml` uses the `git-gateway` backend, which requires
Netlify Identity, and the site is hosted on GitHub Pages. Its `branch: master`
also points at a branch abandoned since `d4362ca`.

**Acceptance criterion.** No file in `SITE` contains `identity.netlify.com` or
`netlifyIdentity`.

---

### R6 — Analytics is GA4, and never emitted when unconfigured

**Defect.** `google_analytics: "UA-144580764-1"` is a Universal Analytics
property. UA stopped processing data on 2023-07-01. The tag still loaded and
still fired `gtag('config', 'UA-…')`, collecting nothing.

The old `_includes/stats.html` also guarded on
`window.location.hostname != 'localhost'` at *runtime*, below an
`<script async src>` tag — so gtag.js downloaded in local development anyway and
only the `config` call was suppressed.

**Acceptance criteria.**

- No file in `SITE` contains `UA-`-prefixed measurement IDs.
- With `google_analytics: ""` (current state), no file in `SITE` references
  `googletagmanager.com`.
- With `google_analytics: "G-TEST123456"` and `JEKYLL_ENV=production`, the
  homepage contains exactly that ID and a `gtag/js` script tag.
- With `google_analytics: "G-TEST123456"` and `JEKYLL_ENV=development`, no file
  references `googletagmanager.com`.
- With `google_analytics` **absent or nil** and `JEKYLL_ENV=production`, no file
  references `googletagmanager.com`. This is a distinct case from the empty
  string: in Liquid, `nil != ""` evaluates to **true**, so a gate written only as
  `{% if site.google_analytics != "" %}` fires on a missing key and emits a tag
  with an empty id. Verified against the pinned `liquid 4.0.4`.

  Testing this case cannot be done by layering a fixture config that sets the key
  to nil. Jekyll 3.10's `Jekyll::Utils.merge_values` contains `if new_val.nil?
  then old_val` — a later config file setting a key to nil deliberately preserves
  the earlier file's value, so `site.google_analytics` still resolves to `""`.
  The faithful reproduction is to derive a config from the real `_config.yml`
  with the `google_analytics:` line removed and build from that single file,
  which is exactly what deleting the line in production would produce.

**Operator action required (not testable here).** Analytics is currently *off*.
A GA4 property must be created and its `G-XXXXXXXXXX` ID pasted into
`_config.yml`. Verification must be done from a network without a Pi-hole —
`googletagmanager.com` is DNS-sinkholed to `0.0.0.0` on the maintainer's LAN.

---

### R7 — Inline JavaScript must survive minification

**Defect — the important one.** `_layouts/compress.html` strips all newlines
from the document. `_includes/comments.html` contained:

```js
if ((window.innerHeight + window.scrollY) >= (document.body.offsetHeight - 800)) {
    //hit bottom of page
    if (disqus_loaded==false)
        load_disqus()
}
```

Minified, the `//` comment swallows the rest of the line:

```js
… ) { //hit bottom of page if (disqus_loaded==false) load_disqus() } };
```

The braces never close, so the **entire script block fails to parse** and
`load_disqus` is never defined. Disqus comments have therefore never loaded on
any post. Both `comments.html` and `compress.html` came from the theme
(`329908a`, 2019-07-21 / `c468155`, 2020-06-14) and were unmodified since, so
this is an upstream Jekflix defect present for the life of the blog. Confirmed
against the live site, not only a local build.

**Acceptance criteria.**

- Every inline `<script>` in `SITE` (i.e. `<script>` without a `src`, excluding
  `type="application/ld+json"`) parses as valid JavaScript.
- Every `<script type="application/ld+json">` in `SITE` parses as valid JSON.
- No source file under `_includes/` or `_layouts/` contains a `//` line comment
  inside an inline `<script>` block.

The first criterion is the real test; the third is a faster, more direct
diagnostic when it fails.

**Rule for this repo:** never use `//` comments inside an inline `<script>`.
Any layout descending from `compress.html` collapses newlines, and HTML
minifiers do not parse JavaScript.

---

### R8 — The suite runs in CI as a blocking gate

**Defect.** `.github/workflows/ci.yml`'s `validate` job sets
`continue-on-error: true` on its only assertion step, so it cannot fail a build.

**Acceptance criteria.**

- `bundle exec rake test` builds the site and runs the full suite.
- The suite runs in CI on pull requests and pushes to `main`.
- The step has no `continue-on-error`.

## 5. Test strategy

**Assert against build output, not templates.** Every requirement except R7's
third criterion is a statement about what Jekyll *emits*. Testing the output
catches defects introduced by Liquid, by the theme, or by the minifier — the
last of which is exactly how R7 was missed for seven years.

**Tooling.** Ruby + `minitest`, matching the existing toolchain.

- `minitest` is a *bundled* gem in Ruby 3.4, not a default gem — it must be
  declared in the `Gemfile` or `require "minitest/autorun"` fails under
  `bundle exec`. (Verified.)
- `nokogiri` is already resolved in `Gemfile.lock` via `html-proofer`, but is
  declared explicitly since the suite depends on it directly.
- No npm packages. `node --check` is used as a JS syntax checker; Node is a
  system binary, present on `ubuntu-latest`, and adds no package dependency.

**Build once, assert many.** A single production build into a temp directory is
shared by all output tests. R6 needs two extra builds with overridden config.

**Pre-validated helpers.** The contrast helper was checked against known WCAG
values before being written into the plan:

| Pair | Expected | Source |
|---|---:|---|
| `#ffffff` / `#000000` | 21.0 | WCAG maximum |
| `#0d0d0d` / `#0d0d0d` | 1.0 | identical colours |
| `#4a4a4a` / `#0d0d0d` | 2.19 | **matches Lighthouse's reported value** |
| `#8a8a8a` / `#0d0d0d` | ~5.6 | proposed replacement |

## 6. TDD compliance note

The remediation code already exists, uncommitted, on
`fix/lighthouse-a11y-seo-and-ga4`. Strict TDD requires that production code
never precede a failing test.

This spec's plan resolves that honestly rather than by exception: **`main` still
holds the unmodified pre-fix code.** Task 1 resets the working tree to that
state, so every test in the suite is written and then observed failing against
genuinely unfixed code. Each subsequent task re-applies one fix and observes the
corresponding test go green.

This satisfies the rule that matters — *"if you didn't watch the test fail, you
don't know if it tests the right thing"* — with real observed failures rather
than a claim. It requires the maintainer's agreement before execution, since it
deviates from "delete the code and start over".

## 7. Expected outcome

Measured after the fixes, re-running Lighthouse against a local production
build (Performance omitted — a localhost run is not comparable to the live
network):

| Page | Category | Before | After |
|---|---|---:|---:|
| Homepage | Accessibility | 82 | 100 |
| Homepage | SEO | 92 | 100 |
| Homepage | Best Practices | 73 | 100 |
| Post | Accessibility | 93 | 96 |
| Post | SEO | 100 | 100 |
| Post | Best Practices | 73 | 77 |

Post-page residuals are the two deferred non-goals: `third-party-cookies`
(hotlinked pixabay hero images) and `target-size` (category chips).
