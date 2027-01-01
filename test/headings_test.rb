# frozen_string_literal: true

require "test_helper"

class HeadingsTest < Minitest::Test
  def test_every_page_has_one_h1
    offenders = []
    each_document do |path, document|
      count = document.css("h1").size
      offenders << "#{rel(path)}: #{count}" unless count == 1
    end

    assert_empty offenders, "pages without exactly one h1"
  end
end
