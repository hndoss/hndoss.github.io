# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require "json"
require "yaml"
require "open3"
require "tmpdir"
require "fileutils"

REPO_ROOT = File.expand_path("..", __dir__)

require_relative "support/contrast"
require_relative "support/javascript"

module SiteBuild
  module_function

  # Builds the site into `dest` and returns it. Raises with jekyll's output on failure.
  def build(dest, env: { "JEKYLL_ENV" => "production" }, extra_config: nil, configs: nil)
    config_list = configs || (["_config.yml"] + Array(extra_config))
    command = ["bundle", "exec", "jekyll", "build",
               "--destination", dest, "--config", config_list.join(",")]
    output, status = Open3.capture2e(env, *command, chdir: REPO_ROOT)
    raise "jekyll build failed:\n#{output}" unless status.success?

    dest
  end

  # One production build shared across the suite.
  def default
    @default ||= begin
      dir = build(Dir.mktmpdir("site-test-"))
      at_exit { FileUtils.remove_entry(dir) if Dir.exist?(dir) }
      dir
    end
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
