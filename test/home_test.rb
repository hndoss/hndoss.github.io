# frozen_string_literal: true

require "test_helper"

class HomeTest < Minitest::Test
  INTRO = "I'm Héctor, a DevOps engineer. I write about infrastructure, homelabs and working with AI agents."

  def home
    @home ||= Nokogiri::HTML5.parse(File.read(File.join(site_dir, "index.html")))
  end

  def test_intro_says_who_writes_and_about_what
    intro = home.at_css(".intro")
    refute_nil intro, "the homepage has no intro"
    assert_equal INTRO, intro.text.split.join(" ")
  end

  def test_every_post_has_a_card_newest_first
    dates = home.css("#grid .box-item time").map { |time| time["datetime"] }
    posts = Dir.glob(File.join(REPO_ROOT, "_posts", "**", "*.md"))

    assert_equal posts.size, dates.size
    assert_equal dates.sort.reverse, dates
  end

  def test_no_hero
    assert_nil home.at_css(".hero")
  end
end
