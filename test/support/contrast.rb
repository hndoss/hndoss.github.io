# frozen_string_literal: true

# WCAG 2.1 relative luminance and contrast ratio.
# https://www.w3.org/TR/WCAG21/#dfn-relative-luminance
module Contrast
  module_function

  def srgb_to_linear(channel)
    c = channel / 255.0
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055)**2.4
  end

  def relative_luminance(hex)
    r, g, b = hex.delete("#").scan(/../).map { |pair| pair.to_i(16) }
    (0.2126 * srgb_to_linear(r)) + (0.7152 * srgb_to_linear(g)) + (0.0722 * srgb_to_linear(b))
  end

  def contrast_ratio(foreground, background)
    lighter, darker = [relative_luminance(foreground), relative_luminance(background)].minmax.reverse
    ((lighter + 0.05) / (darker + 0.05)).round(2)
  end
end
