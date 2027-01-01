# frozen_string_literal: true

require "test_helper"

class MarkupTest < Minitest::Test
  def test_no_invented_process_columns
    assert_empty grep_site(/%CPU/)
  end

  def test_no_exit_modal
    pages = []
    each_document { |path, doc| pages << rel(path) if doc.at_css(".modal.exit") }

    assert_empty pages
  end

  def test_code_has_no_pagination_escapes
    assert_empty grep_site(/~\|[#<\-=]\|/)
  end
end
