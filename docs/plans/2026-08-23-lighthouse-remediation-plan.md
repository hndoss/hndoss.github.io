# Lighthouse Remediation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix seven accessibility/SEO/hygiene defects plus a seven-year-old JavaScript minification bug, and lock each one behind a test that fails against the pre-fix code.

**Architecture:** A Ruby `minitest` suite asserts against a *production build* of the site rather than against templates, because several defects (notably the minifier swallowing a `//` comment) exist only in emitted output. One shared build is reused by most tests; the analytics tests trigger two extra builds with overridden config. Tests run via `rake` and gate CI.

**Tech Stack:** Ruby 3.4, Jekyll, minitest, nokogiri, `node --check` (system binary, no npm packages).

**Spec:** [`2026-08-23-lighthouse-remediation-spec.md`](./2026-08-23-lighthouse-remediation-spec.md)

## Global Constraints

- No npm/Node **package** dependencies. `#132` removed the Gulp build to eliminate npm vulnerabilities; do not reintroduce a `package.json`. `node --check` is used as a system binary only.
- No new dependency shipped to visitors. All additions are `group :test`.
- Assert against build output (`JEKYLL_ENV=production`) unless the requirement is explicitly about source (R1 tokens, R7 third criterion).
- Assert against `assets/css/styles.css`. `assets/css/main.css` is a stale 2020 artifact that no page loads.
- Commit messages follow Conventional Commits: lowercase, imperative, no trailing period, body explains *why*, no hard-wrapping.
- Do not commit unless the maintainer asks. Steps labelled **Commit** are written out but gated on that.

---

## File Structure

**Created:**

| Path | Responsibility |
|---|---|
| `Rakefile` | `rake test` entry point |
| `test/test_helper.rb` | Builds the site once; shared assertions/helpers |
| `test/support/contrast.rb` | WCAG relative-luminance and contrast-ratio maths |
| `test/support/javascript.rb` | `node --check` wrapper |
| `test/fixtures/_config_ga4.yml` | Config overlay supplying a test GA4 ID |
| `test/contrast_test.rb` | R1 |
| `test/images_test.rb` | R2 |
| `test/links_test.rb` | R3 |
| `test/published_files_test.rb` | R4 |
| `test/netlify_test.rb` | R5 |
| `test/analytics_test.rb` | R6 |
| `test/inline_scripts_test.rb` | R7 |

**Modified:** `Gemfile`, `.github/workflows/ci.yml`, `_includes/head.html`, and the ten remediation files listed in Task 1.

---

## Task 1: Test harness and RED baseline

Establishes the harness *and* resets the tree so every later test is observed failing against genuinely unfixed code.

**Files:**
- Create: `Rakefile`, `test/test_helper.rb`, `test/support/contrast.rb`, `test/support/javascript.rb`
- Modify: `Gemfile`
- Reset: the ten remediation files, to their `main` state

**Interfaces:**
- Produces: `REPO_ROOT`, `SiteBuild.build(dest, env:, extra_config:)`, `SiteBuild.default`, and mixin `SiteHelpers` exposing `site_dir`, `each_document`, `grep_site(regexp)`, `rel(path)`, `site_config`. Produces `contrast_ratio(fg, bg)` and `javascript_syntax_error(source)`.

- [ ] **Step 1: Reset the remediation to pre-fix state**

The fixes currently sit uncommitted on `fix/lighthouse-a11y-seo-and-ga4`. Stash them so the suite starts from real RED. The stash is the reference for *what* to re-apply, one task at a time.

```bash
git stash push -m "lighthouse remediation (re-applied task-by-task)" -- \
  _config.yml _includes/comments.html _includes/footer.html _includes/modal.html \
  _includes/recommendation.html _includes/stats.html _layouts/home.html \
  _layouts/main.html _sass/_footer.scss _sass/_theme.scss
git status --short
```

Expected: those ten files no longer listed as modified.

- [ ] **Step 2: Add test dependencies**

`minitest` is a *bundled* gem in Ruby 3.4, not a default gem — without declaring it, `require "minitest/autorun"` fails under `bundle exec`. Append to `Gemfile`:

```ruby
group :test do
  gem "rake", "~> 13.0"
  gem "minitest", "~> 5.0"
  gem "nokogiri", "~> 1.13"
end
```

```bash
bundle install
```

- [ ] **Step 3: Write the contrast helper**

`test/support/contrast.rb`:

```ruby
# frozen_string_literal: true

# WCAG 2.1 relative luminance and contrast ratio.
# https://www.w3.org/TR/WCAG21/#dfn-relative-luminance
module Contrast
  module_function

  def srgb_to_linear(channel)
    c = channel / 255.0
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055)**2.4
  end

  def relative_luminance(hex)
    r, g, b = hex.delete("#").scan(/../).map { |pair| pair.to_i(16) }
    (0.2126 * srgb_to_linear(r)) + (0.7152 * srgb_to_linear(g)) + (0.0722 * srgb_to_linear(b))
  end

  def contrast_ratio(foreground, background)
    lighter, darker = [relative_luminance(foreground), relative_luminance(background)].minmax.reverse
    ((lighter + 0.05) / (darker + 0.05)).round(2)
  end
end
```

- [ ] **Step 4: Write the JavaScript syntax helper**

`test/support/javascript.rb`:

```ruby
# frozen_string_literal: true

require "open3"
require "tempfile"

module JavaScript
  module_function

  # Returns nil when `source` parses, or a one-line error description when it does not.
  def syntax_error(source)
    Tempfile.create(["inline", ".js"]) do |file|
      file.write(source)
      file.flush
      output, status = Open3.capture2e("node", "--check", file.path)
      return nil if status.success?

      return output.lines.grep(/Error/).first&.strip || output.strip[0, 160]
    end
  end

  def available?
    _out, status = Open3.capture2e("node", "--version")
    status.success?
  rescue Errno::ENOENT
    false
  end
end
```

- [ ] **Step 5: Write the test helper**

`test/test_helper.rb`:

```ruby
# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require "json"
require "yaml"
require "open3"
require "tmpdir"

REPO_ROOT = File.expand_path("..", __dir__)

require_relative "support/contrast"
require_relative "support/javascript"

module SiteBuild
  module_function

  # Builds the site into `dest` and returns it. Raises with jekyll's output on failure.
  def build(dest, env: { "JEKYLL_ENV" => "production" }, extra_config: nil)
    configs = ["_config.yml"]
    configs << extra_config if extra_config
    command = ["bundle", "exec", "jekyll", "build",
               "--destination", dest, "--config", configs.join(",")]
    output, status = Open3.capture2e(env, *command, chdir: REPO_ROOT)
    raise "jekyll build failed:\n#{output}" unless status.success?

    dest
  end

  # One production build shared across the suite.
  def default
    @default ||= build(Dir.mktmpdir("site-test-"))
  end
end

module SiteHelpers
  include Contrast

  def site_dir
    SiteBuild.default
  end

  def html_files
    Dir.glob(File.join(site_dir, "**", "*.html")).sort
  end

  def each_document
    html_files.each { |path| yield path, Nokogiri::HTML5.parse(File.read(path)) }
  end

  # Relative path for readable failure messages.
  def rel(path)
    path.sub("#{site_dir}/", "")
  end

  # Every built page matching `regexp`, as relative paths.
  def grep_site(regexp)
    html_files.select { |path| File.read(path).match?(regexp) }.map { |path| rel(path) }
  end

  def site_config
    @site_config ||= YAML.load_file(File.join(REPO_ROOT, "_config.yml"))
  end

  def scss_token(name)
    source = File.read(File.join(REPO_ROOT, "_sass", "_theme.scss"))
    match = source.match(/^\$#{Regexp.escape(name)}:\s*(#\h{6})/)
    raise "token $#{name} not found in _sass/_theme.scss" if match.nil?

    match[1]
  end
end

class Minitest::Test
  include SiteHelpers
end
```

- [ ] **Step 6: Write the Rakefile**

```ruby
# frozen_string_literal: true

require "rake/testtask"

Rake::TestTask.new(:test) do |t|
  t.libs << "test"
  t.test_files = FileList["test/**/*_test.rb"]
  t.warning = false
end

task default: :test
```

- [ ] **Step 7: Verify the harness runs and builds the site**

```bash
bundle exec rake test
```

Expected: `0 runs, 0 assertions, 0 failures` — no test files exist yet. A `jekyll build failed` error here means the harness is broken; fix before continuing.

- [ ] **Step 8: Commit**

```bash
git add Gemfile Gemfile.lock Rakefile test/
git commit -m "test: add minitest harness asserting against a production build

Defects found by the 2026-08-22 Lighthouse audit had no test coverage, and the only CI validation step could not fail a build. Assertions target build output because some defects exist only after minification."
```

---

## Task 2: R7 — inline JavaScript must survive minification

Highest value: this bug has silently disabled Disqus comments since the theme was installed in 2019.

**Files:**
- Create: `test/inline_scripts_test.rb`
- Modify: `_includes/comments.html:23`

**Interfaces:**
- Consumes: `SiteHelpers#each_document`, `SiteHelpers#rel`, `JavaScript.syntax_error`

- [ ] **Step 1: Write the failing test**

`test/inline_scripts_test.rb`:

```ruby
# frozen_string_literal: true

require "test_helper"

class InlineScriptsTest < Minitest::Test
  def test_node_is_available_for_syntax_checking
    assert JavaScript.available?, "node is required to syntax-check inline scripts"
  end

  def test_every_inline_script_parses_as_javascript
    failures = []
    each_document do |path, doc|
      doc.css("script").each_with_index do |node, index|
        next if node["src"]
        next if (node["type"] || "").downcase.include?("json")
        next if node.text.strip.empty?

        error = JavaScript.syntax_error(node.text)
        failures << "#{rel(path)} script[#{index}]: #{error}" if error
      end
    end
    assert_empty failures
  end

  def test_every_json_ld_block_parses
    failures = []
    each_document do |path, doc|
      doc.css('script[type="application/ld+json"]').each_with_index do |node, index|
        JSON.parse(node.text)
      rescue JSON::ParserError => e
        failures << "#{rel(path)} ld+json[#{index}]: #{e.message[0, 120]}"
      end
    end
    assert_empty failures
  end

  # compress.html strips every newline, so a // comment swallows the rest of the line.
  def test_no_line_comments_inside_inline_scripts_in_source
    offenders = []
    Dir.glob(File.join(REPO_ROOT, "{_includes,_layouts}", "**", "*.html")).sort.each do |file|
      inside_inline_script = false
      File.readlines(file).each_with_index do |line, index|
        inside_inline_script = true  if line.include?("<script") && !line.include?("src=")
        inside_inline_script = false if line.include?("</script>")
        next unless inside_inline_script
        next unless line.strip.start_with?("//")

        offenders << "#{file.sub("#{REPO_ROOT}/", '')}:#{index + 1}: #{line.strip[0, 60]}"
      end
    end
    assert_empty offenders, "compress.html strips newlines; // swallows the rest of the line"
  end
end
```

- [ ] **Step 2: Run to verify it fails**

```bash
bundle exec rake test TEST=test/inline_scripts_test.rb
```

Expected: two failures.
- `test_every_inline_script_parses_as_javascript` — every post page listed with `SyntaxError: Unexpected end of input`
- `test_no_line_comments_inside_inline_scripts_in_source` — `_includes/comments.html:23: //hit bottom of page`

If `test_every_inline_script_parses_as_javascript` passes, the harness is not reaching post pages — investigate before continuing.

- [ ] **Step 3: Write minimal implementation**

`_includes/comments.html:23` — change the line comment to a block comment:

```html
            /* hit bottom of page */
```

- [ ] **Step 4: Run to verify it passes**

```bash
bundle exec rake test TEST=test/inline_scripts_test.rb
```

Expected: `4 runs, 4 assertions, 0 failures`.

- [ ] **Step 5: Commit**

```bash
git add test/inline_scripts_test.rb _includes/comments.html
git commit -m "fix: stop minifier swallowing the disqus scroll handler

compress.html strips newlines, so the // comment absorbed the rest of the line and left the braces unclosed. The whole block failed to parse, so load_disqus was never defined and comments never loaded on any post."
```

---

## Task 3: R1 — WCAG AA colour contrast

**Files:**
- Create: `test/contrast_test.rb`
- Modify: `_sass/_theme.scss:15`, `_sass/_footer.scss:134`

**Interfaces:**
- Consumes: `Contrast#contrast_ratio`, `SiteHelpers#scss_token`, `SiteHelpers#site_dir`

- [ ] **Step 1: Write the failing test**

`test/contrast_test.rb`:

```ruby
# frozen_string_literal: true

require "test_helper"

class ContrastTest < Minitest::Test
  CARD_BACKGROUND = "#0d0d0d"
  WCAG_AA_NORMAL_TEXT = 4.5

  # Calibration: 2.19 is the value Lighthouse independently reported for the
  # pre-fix pair, so a passing assertion here proves the helper is correct.
  def test_contrast_helper_matches_known_wcag_values
    assert_equal 21.0, contrast_ratio("#ffffff", "#000000")
    assert_equal 1.0,  contrast_ratio(CARD_BACKGROUND, CARD_BACKGROUND)
    assert_equal 2.19, contrast_ratio("#4a4a4a", CARD_BACKGROUND)
  end

  def test_terminal_dim_meets_wcag_aa_on_the_card_background
    dim = scss_token("terminal-dim")
    background = scss_token("terminal-card-bg")
    ratio = contrast_ratio(dim, background)

    assert_operator ratio, :>=, WCAG_AA_NORMAL_TEXT,
                    "$terminal-dim #{dim} on #{background} is #{ratio}:1"
  end

  # rgba() on the dim token re-darkens it below the ratio asserted above.
  def test_no_stylesheet_redarkens_the_dim_token
    offenders = Dir.glob(File.join(REPO_ROOT, "_sass", "*.scss")).select do |file|
      File.read(file).match?(/rgba\(\s*\$terminal-dim/)
    end
    assert_empty offenders.map { |file| File.basename(file) }
  end

  def test_compiled_stylesheet_does_not_ship_the_failing_colour
    css = File.read(File.join(site_dir, "assets", "css", "styles.css"))
    refute_includes css, "4a4a4a"
  end
end
```

- [ ] **Step 2: Run to verify it fails**

```bash
bundle exec rake test TEST=test/contrast_test.rb
```

Expected: three failures.
- `test_terminal_dim_meets_wcag_aa_on_the_card_background` — `$terminal-dim #4a4a4a on #0d0d0d is 2.19:1`
- `test_no_stylesheet_redarkens_the_dim_token` — `["_footer.scss"]`
- `test_compiled_stylesheet_does_not_ship_the_failing_colour`

`test_contrast_helper_matches_known_wcag_values` must **pass** — it tests the helper, not the site. If it fails, the maths is wrong; fix that first.

- [ ] **Step 3: Write minimal implementation**

`_sass/_theme.scss:15`:

```scss
$terminal-dim: #8a8a8a;  // 5.6:1 on $terminal-card-bg (WCAG AA needs 4.5:1)
```

`_sass/_footer.scss:134`:

```scss
  color: $terminal-dim;
```

- [ ] **Step 4: Run to verify it passes**

```bash
bundle exec rake test TEST=test/contrast_test.rb
```

Expected: `4 runs, 0 failures`.

- [ ] **Step 5: Commit**

```bash
git add test/contrast_test.rb _sass/_theme.scss _sass/_footer.scss
git commit -m "fix: raise dim text colour to meet WCAG AA

\$terminal-dim was 2.19:1 against the card background where AA needs 4.5:1, and .footer-sys re-darkened it to 1.51:1. The token is used in 32 places, so one value fixes nearly every contrast failure in the audit."
```

---

## Task 4: R2 + R3 — every image has an `alt`, every link has an accessible name

Amended per controller ruling F2. These were separate tasks; the original Task 5
tried to `git stash push` files Task 4 had already committed, which stashes
nothing and would have shown a false green. Writing both tests before the single
shared fix preserves genuine observed RED for both requirements.

R2 and R3 are distinct: `alt=""` satisfies R2 but leaves an image-only link with
no accessible name, failing R3.

**Files:**
- Create: `test/images_test.rb`, `test/links_test.rb`
- Modify: `_layouts/home.html:59,61,64,66,69,71`, `_includes/recommendation.html:23,25,27`, `_includes/modal.html:19,21,23`

**Interfaces:**
- Consumes: `SiteHelpers#each_document`, `SiteHelpers#rel`

- [ ] **Step 1: Write the two failing tests**

`test/images_test.rb`:

```ruby
# frozen_string_literal: true

require "test_helper"

class ImagesTest < Minitest::Test
  # alt="" is correct for decorative images; the attribute must simply exist.
  def test_every_image_has_an_alt_attribute
    missing = []
    each_document do |path, doc|
      doc.css("img").each do |img|
        next if img.attributes.key?("alt")

        missing << "#{rel(path)}: #{img.to_html[0, 90]}"
      end
    end
    assert_empty missing
  end
end
```

`test/links_test.rb`:

```ruby
# frozen_string_literal: true

require "test_helper"

class LinksTest < Minitest::Test
  def test_every_link_has_an_accessible_name
    nameless = []
    each_document do |path, doc|
      doc.css("a[href]").each do |link|
        next unless link.text.strip.empty?
        next if present?(link["aria-label"]) || present?(link["title"])
        next if link.css("img").any? { |img| present?(img["alt"]) }

        nameless << "#{rel(path)}: #{link.to_html[0, 90]}"
      end
    end
    assert_empty nameless
  end

  private

  def present?(value)
    !value.nil? && !value.strip.empty?
  end
end
```

- [ ] **Step 2: Run to verify both fail**

```bash
bundle exec rake test TEST=test/images_test.rb
bundle exec rake test TEST=test/links_test.rb
```

Expected, in order:
- `test_every_image_has_an_alt_attribute` fails, listing homepage card images plus the recommendation and modal images.
- `test_every_link_has_an_accessible_name` fails, listing every `<a class="cover">` element on the homepage (13 in a local build, which includes two untracked draft posts; 11 in CI, which does not). Do not treat the count as an assertion — the test asserts the list is empty, not its length.

If either passes, stop — the harness is not reaching the pages it should.

- [ ] **Step 3: Write minimal implementation**

In `_layouts/home.html` the cover link contains only images, so the image names
the link. Use the post title, matching the convention already in
`_layouts/category.html`. Add to all six tags (three `preload`, three inside
`<noscript>`):

```liquid
alt="{{ post.title }}"
```

In `_includes/recommendation.html` and `_includes/modal.html` an `<h3>` inside
the same anchor already names the link, so the images are decorative.
Duplicating the title would make a screen reader announce it twice. Add to all
six tags:

```html
alt=""
```

- [ ] **Step 4: Run to verify both pass**

```bash
bundle exec rake test
```

Expected: all tests green, including the Task 2 and Task 3 suites.

- [ ] **Step 5: Commit**

```bash
git add test/images_test.rb test/links_test.rb _layouts/home.html _includes/recommendation.html _includes/modal.html
git commit -m "fix: give every image an alt and every link an accessible name

Homepage cover images name their link and take the post title; recommendation and modal images sit beside an h3 that already names the link, so they are decorative and take an empty alt. An image-only link with alt=\"\" would have a
valid image but no accessible name, so both are asserted separately."
```

---

## Task 5: folded into Task 4

Removed by controller ruling F2. Its requirement (R3) is covered by
`test/links_test.rb` in Task 4. Numbering of later tasks is unchanged so briefs
stay aligned with the ledger. **Do not dispatch this task.**

---


## Task 6: R4 — repo tooling is not published

**Files:**
- Create: `test/published_files_test.rb`
- Modify: `_config.yml` (`exclude:` list)

- [ ] **Step 1: Write the failing test**

`test/published_files_test.rb`:

```ruby
# frozen_string_literal: true

require "test_helper"

class PublishedFilesTest < Minitest::Test
  # Verified live on 2026-08-22: /CLAUDE.md, /scripts/new-post.sh,
  # /jekflix.gemspec and /admin/ all returned 200.
  INTERNAL_PATHS = %w[CLAUDE.md scripts docs jekflix.gemspec admin].freeze

  def test_repo_tooling_is_not_published
    published = INTERNAL_PATHS.select { |path| File.exist?(File.join(site_dir, path)) }
    assert_empty published
  end

  # Jekyll skips dot-directories by default; this documents the reliance.
  def test_dot_directories_are_not_published
    published = %w[.github .claude].select { |path| File.exist?(File.join(site_dir, path)) }
    assert_empty published
  end
end
```

- [ ] **Step 2: Run to verify it fails**

```bash
bundle exec rake test TEST=test/published_files_test.rb
```

Expected: `test_repo_tooling_is_not_published` fails listing all five paths. `test_dot_directories_are_not_published` passes.

- [ ] **Step 3: Write minimal implementation**

Append inside the `exclude:` array in `_config.yml`:

```yaml
    # Repo tooling and internal docs - not site content
    "CLAUDE.md",
    "scripts",
    "docs",
    "jekflix.gemspec",
    "admin",
```

- [ ] **Step 4: Run to verify it passes**

```bash
bundle exec rake test TEST=test/published_files_test.rb
```

Expected: `2 runs, 0 failures`.

- [ ] **Step 5: Commit**

```bash
git add test/published_files_test.rb _config.yml
git commit -m "fix: stop publishing repo tooling and internal docs

The exclude list was the theme's original and had not kept pace with files added since, so CLAUDE.md, scripts/ and the unusable admin/ were all served."
```

---

## Task 7: R5 — remove dead Netlify CMS assets

**Files:**
- Create: `test/netlify_test.rb`
- Modify: `_includes/footer.html` (delete the widget script), `_layouts/main.html` (delete the `netlifyIdentity` block)

- [ ] **Step 1: Write the failing test**

`test/netlify_test.rb`:

```ruby
# frozen_string_literal: true

require "test_helper"

class NetlifyTest < Minitest::Test
  # git-gateway needs Netlify Identity, which GitHub Pages cannot provide, so
  # the widget is a third-party request on every page for a dead feature.
  def test_no_netlify_identity_references
    assert_empty grep_site(/identity\.netlify\.com|netlifyIdentity/)
  end
end
```

- [ ] **Step 2: Run to verify it fails**

```bash
bundle exec rake test TEST=test/netlify_test.rb
```

Expected: failure listing every built page.

- [ ] **Step 3: Write minimal implementation**

Delete from `_includes/footer.html`:

```html
<!-- Include the script that allows Netlify CMS login -->
<script src="https://identity.netlify.com/v1/netlify-identity-widget.js"></script>
```

Delete the entire trailing `<script>` block from `_layouts/main.html`, leaving:

```html
---
layout: base
body_class: main-page
---
<section class="content">
    {{ content }}
</section>
```

- [ ] **Step 4: Run to verify it passes**

```bash
bundle exec rake test TEST=test/netlify_test.rb
```

Expected: `1 run, 0 failures`.

- [ ] **Step 5: Commit**

```bash
git add test/netlify_test.rb _includes/footer.html _layouts/main.html
git commit -m "fix: drop the unusable Netlify Identity widget

The CMS it authenticates for cannot run on GitHub Pages and its config still points at the abandoned master branch, so every page paid for a third-party request that could never do anything."
```

---

## Task 8: R6 — GA4 analytics, gated

**Files:**
- Create: `test/analytics_test.rb`, `test/fixtures/_config_ga4.yml`
- Modify: `_config.yml` (`google_analytics`), `_includes/stats.html`

- [ ] **Step 1: Create the config fixture**

`test/fixtures/_config_ga4.yml`:

```yaml
google_analytics: "G-TEST123456"
```

- [ ] **Step 2: Write the failing test**

`test/analytics_test.rb`:

```ruby
# frozen_string_literal: true

require "test_helper"

class AnalyticsTest < Minitest::Test
  GA4_FIXTURE = "test/fixtures/_config_ga4.yml"

  # Universal Analytics stopped collecting on 2023-07-01.
  def test_no_universal_analytics_ids_anywhere
    assert_empty grep_site(/UA-\d{4,}-\d+/)
  end

  def test_measurement_id_is_unset_or_ga4
    id = site_config["google_analytics"].to_s
    assert(id.empty? || id.start_with?("G-"), "expected empty or a G- id, got #{id.inspect}")
  end

  def test_no_analytics_tag_when_measurement_id_is_empty
    skip "a measurement id is configured" unless site_config["google_analytics"].to_s.empty?

    assert_empty grep_site(/googletagmanager\.com/)
  end

  def test_ga4_tag_is_emitted_in_production_when_configured
    Dir.mktmpdir("ga4-prod-") do |dest|
      SiteBuild.build(dest, env: { "JEKYLL_ENV" => "production" }, extra_config: GA4_FIXTURE)
      home = File.read(File.join(dest, "index.html"))

      assert_includes home, "G-TEST123456"
      assert_includes home, "googletagmanager.com/gtag/js"
    end
  end

  # The old include downloaded gtag.js in development and only suppressed the
  # config call, because the async script tag sat above the runtime guard.
  def test_no_ga4_tag_outside_production
    Dir.mktmpdir("ga4-dev-") do |dest|
      SiteBuild.build(dest, env: { "JEKYLL_ENV" => "development" }, extra_config: GA4_FIXTURE)
      home = File.read(File.join(dest, "index.html"))

      refute_includes home, "googletagmanager.com"
    end
  end
end
```

- [ ] **Step 3: Run to verify it fails**

```bash
bundle exec rake test TEST=test/analytics_test.rb
```

Expected: three failures.
- `test_no_universal_analytics_ids_anywhere` — every page
- `test_measurement_id_is_unset_or_ga4` — `got "UA-144580764-1"`
- `test_no_ga4_tag_outside_production` — gtag.js present in a development build

`test_no_analytics_tag_when_measurement_id_is_empty` skips while the UA id is still set.

- [ ] **Step 4: Write minimal implementation**

`_config.yml` — replace the UA line:

```yaml
# GA4 measurement ID (format: G-XXXXXXXXXX). Universal Analytics (UA-) stopped
# collecting on 2023-07-01. Leave empty to render no analytics tag at all.
google_analytics: ""
```

Replace `_includes/stats.html` entirely:

```liquid
{% if site.google_analytics != "" and jekyll.environment == "production" %}
<!-- Google Analytics 4 (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id={{ site.google_analytics }}"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', '{{ site.google_analytics }}');
</script>
{% endif %}
```

- [ ] **Step 5: Run to verify it passes**

```bash
bundle exec rake test TEST=test/analytics_test.rb
```

Expected: `5 runs, 0 failures` — `test_no_analytics_tag_when_measurement_id_is_empty` now runs rather than skipping.

- [ ] **Step 6: Commit**

```bash
git add test/analytics_test.rb test/fixtures/_config_ga4.yml _config.yml _includes/stats.html
git commit -m "fix: replace dead UA property with a gated GA4 tag

UA-144580764-1 stopped collecting in July 2023 but still loaded on every page. Gating on jekyll.environment moves the dev check to build time, where the old runtime hostname guard let gtag.js download anyway."
```

**Operator follow-up (not part of this plan):** analytics is now off. Create a GA4 property, paste its `G-XXXXXXXXXX` id into `_config.yml`, and verify from a network without a Pi-hole — `googletagmanager.com` resolves to `0.0.0.0` on the maintainer's LAN.

---

## Task 9: R8 — make CI a blocking gate

**Files:**
- Modify: `.github/workflows/ci.yml`, `_includes/head.html:68,73`

- [ ] **Step 1: Fix the two broken icon references**

`htmlproofer` currently cannot fail, which is hiding two dead links. Making it blocking without fixing them turns CI red immediately.

`_includes/head.html:68` — the file on disk is `apple-icon-72x72.png`, not `apple-touch-icon-72x72.png`:

```html
    <link rel="apple-touch-icon" sizes="72x72" href="/assets/img/icons/apple-icon-72x72.png" />
```

`_includes/head.html:73` — no 76×76 file exists in `assets/img/icons/`. Delete the line:

```html
    <link rel="apple-touch-icon" sizes="76x76" href="/assets/img/icons/apple-touch-icon-76x76.png" />
```

- [ ] **Step 2: Verify the full suite passes locally**

```bash
bundle exec rake test
```

Expected: all tests green, no warnings.

- [ ] **Step 3: Add the test job and make validation blocking**

In `.github/workflows/ci.yml`, add a `test` job alongside `build`:

```yaml
  test:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout
        uses: actions/checkout@v4

      - name: Setup Ruby
        uses: ruby/setup-ruby@v1
        with:
          ruby-version: '3.4'
          bundler-cache: true

      - name: Run site tests
        run: bundle exec rake test
        env:
          JEKYLL_ENV: production
```

In the existing `validate` job, delete the `continue-on-error: true` line from the htmlproofer step.

`node` needs no setup step — it is preinstalled on `ubuntu-latest`.

- [ ] **Step 4: Verify the workflow is valid**

```bash
python3 -c "import yaml,sys; yaml.safe_load(open('.github/workflows/ci.yml')); print('ci.yml parses')"
grep -n 'continue-on-error' .github/workflows/ci.yml || echo "no continue-on-error remains"
```

Expected: `ci.yml parses`, and `no continue-on-error remains`.

- [ ] **Step 5: Commit**

```bash
git add .github/workflows/ci.yml _includes/head.html
git commit -m "ci: run the site test suite as a blocking gate

The htmlproofer step carried continue-on-error, so it could not fail a build and was hiding two dead icon links. Those are fixed here so the gate can be enforced rather than advisory."
```

---

## Task 10: Confirm the audit scores

**Files:** none — verification only.

- [ ] **Step 1: Build and serve a production build**

```bash
bundle exec jekyll build --destination /tmp/site-audit
(cd /tmp/site-audit && python3 -m http.server 8099 --bind 127.0.0.1 &)
```

- [ ] **Step 2: Re-run Lighthouse**

```bash
npx lighthouse http://127.0.0.1:8099/ --output=json --output-path=/tmp/lh-home.json \
  --chrome-flags="--headless=new --no-sandbox" --quiet
npx lighthouse http://127.0.0.1:8099/test-lambdas-with-docker/ --output=json \
  --output-path=/tmp/lh-post.json --chrome-flags="--headless=new --no-sandbox" --quiet
```

- [ ] **Step 3: Check the scores**

```bash
python3 -c "
import json
for name, f in [('home','/tmp/lh-home.json'), ('post','/tmp/lh-post.json')]:
    d = json.load(open(f))
    for c in ['accessibility','seo','best-practices']:
        print(name, c, int(d['categories'][c]['score']*100))
"
```

Expected: home 100/100/100; post 96/100/77. Performance is not comparable from localhost and is not checked here.

- [ ] **Step 4: Stop the server**

```bash
pkill -f 'http.server 8099'
```

---

## Self-Review

**Spec coverage.** R1 → Task 3. R2 → Task 4. R3 → Task 5. R4 → Task 6. R5 → Task 7. R6 → Task 8. R7 → Task 2. R8 → Task 9. Harness → Task 1. Outcome check → Task 10. No requirement is unimplemented.

**Placeholder scan.** No TBD/TODO markers. Every code step carries the literal content to write. Task 5 expects no source change and says so explicitly rather than inventing one.

**Type consistency.** `SiteBuild.build(dest, env:, extra_config:)` is defined in Task 1 and called with those exact keywords in Task 8. `SiteHelpers` methods `site_dir`, `each_document`, `grep_site`, `rel`, `site_config`, `scss_token` are defined in Task 1 and used unchanged thereafter. `Contrast#contrast_ratio` and `JavaScript.syntax_error` / `JavaScript.available?` match their definitions.

**Known risks.**
- Task 1 Step 1 stashes ten files. If the stash is dropped, the reference for the fixes is lost — but every fix is written out literally in Tasks 2–8, so the plan is self-sufficient.
- `Nokogiri::HTML5` requires nokogiri ≥ 1.12; the lock has 1.19.0.
- Tasks 2, 8 and 10 assume `node` is on `PATH`. Task 2 Step 1 asserts this rather than skipping, so a missing binary fails loudly.
