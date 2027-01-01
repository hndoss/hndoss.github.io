# frozen_string_literal: true

require "test_helper"

class NetlifyTest < Minitest::Test
  # git-gateway needs Netlify Identity, which GitHub Pages cannot provide, so
  # the widget is a third-party request on every page for a dead feature.
  def test_no_netlify_identity_references
    assert_empty grep_site(/identity\.netlify\.com|netlifyIdentity/)
  end
end
