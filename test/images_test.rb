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
