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
