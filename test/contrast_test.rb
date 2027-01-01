# frozen_string_literal: true

require "test_helper"

class ContrastTest < Minitest::Test
  CARD_BACKGROUND = "#0d0d0d"
  WCAG_AA_NORMAL_TEXT = 4.5
  WCAG_AAA_NORMAL_TEXT = 7.0

  # Calibration: 2.19 is the value Lighthouse independently reported for the
  # pre-fix pair, so a passing assertion here proves the helper is correct.
  def test_contrast_helper_matches_known_wcag_values
    assert_equal 21.0, contrast_ratio("#ffffff", "#000000")
    assert_equal 1.0,  contrast_ratio(CARD_BACKGROUND, CARD_BACKGROUND)
    assert_equal 2.19, contrast_ratio("#4a4a4a", CARD_BACKGROUND)
  end

  def test_terminal_dim_meets_wcag_aa_on_the_card_background
    dim = scss_token("terminal-dim")
    background = scss_token("terminal-card-bg")
    ratio = contrast_ratio(dim, background)

    assert_operator ratio, :>=, WCAG_AA_NORMAL_TEXT,
                    "$terminal-dim #{dim} on #{background} is #{ratio}:1"
  end

  def test_body_text_meets_wcag_aaa_on_the_page_background
    body = scss_token("terminal-text-body")
    background = scss_token("terminal-bg")
    ratio = contrast_ratio(body, background)

    assert_operator ratio, :>=, WCAG_AAA_NORMAL_TEXT,
                    "$terminal-text-body #{body} on #{background} is #{ratio}:1"
  end

  def test_link_green_meets_wcag_aa_on_the_page_background
    green = scss_token("terminal-green")
    background = scss_token("terminal-bg")
    ratio = contrast_ratio(green, background)

    assert_operator ratio, :>=, WCAG_AA_NORMAL_TEXT,
                    "$terminal-green #{green} on #{background} is #{ratio}:1"
  end

  def test_compiled_stylesheet_has_no_text_glow
    css = File.read(File.join(site_dir, "assets", "css", "styles.css"))
    refute_match(/text-shadow/, css)
  end

  # rgba() on the dim token re-darkens it below the ratio asserted above.
  def test_no_stylesheet_redarkens_the_dim_token
    offenders = Dir.glob(File.join(REPO_ROOT, "_sass", "*.scss")).select do |file|
      File.read(file).match?(/rgba\(\s*\$terminal-dim/)
    end
    assert_empty offenders.map { |file| File.basename(file) }
  end

  def test_compiled_stylesheet_does_not_ship_the_failing_colour
    css = File.read(File.join(site_dir, "assets", "css", "styles.css"))
    refute_includes css, "4a4a4a"
  end
end
