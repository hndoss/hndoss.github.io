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

  # Jekyll's config merge keeps the earlier value when a later file sets a key to
  # nil, so layering a fixture cannot produce the absent-key case. Deriving a
  # config from the real one with the line removed reproduces it faithfully.
  def test_no_analytics_tag_when_measurement_id_is_absent
    base = File.read(File.join(REPO_ROOT, "_config.yml"))
    stripped = base.lines.reject { |line| line.start_with?("google_analytics:") }.join
    refute_equal base, stripped, "expected a google_analytics: line to remove"

    Dir.mktmpdir("ga4-absent-") do |dir|
      config = File.join(dir, "_config_absent.yml")
      File.write(config, stripped)
      destination = File.join(dir, "site")
      SiteBuild.build(destination, env: { "JEKYLL_ENV" => "production" }, configs: [config])

      refute_includes File.read(File.join(destination, "index.html")), "googletagmanager.com"
    end
  end
end
