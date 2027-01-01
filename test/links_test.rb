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
