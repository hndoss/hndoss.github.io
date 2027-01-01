# frozen_string_literal: true

require "test_helper"

# Several suites assert that a list of defects is empty. If the build ever
# stopped emitting post pages, those would pass while checking nothing.
class BuildSanityTest < Minitest::Test
  def test_the_build_contains_the_pages_under_test
    pages = html_files.map { |path| rel(path) }

    assert_operator pages.size, :>=, 20, "build produced only #{pages.size} pages"
    assert_includes pages, "test-lambdas-with-docker/index.html"
    assert_includes pages, "index.html"
  end
end
