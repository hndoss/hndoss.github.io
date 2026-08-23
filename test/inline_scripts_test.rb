# frozen_string_literal: true

require "test_helper"

class InlineScriptsTest < Minitest::Test
  def test_node_is_available_for_syntax_checking
    assert JavaScript.available?, "node is required to syntax-check inline scripts"
  end

  def test_every_inline_script_parses_as_javascript
    failures = []
    each_document do |path, doc|
      doc.css("script").each_with_index do |node, index|
        next if node["src"]
        next if (node["type"] || "").downcase.include?("json")
        next if node.text.strip.empty?

        error = JavaScript.syntax_error(node.text)
        failures << "#{rel(path)} script[#{index}]: #{error}" if error
      end
    end
    assert_empty failures
  end

  def test_every_json_ld_block_parses
    failures = []
    each_document do |path, doc|
      doc.css('script[type="application/ld+json"]').each_with_index do |node, index|
        JSON.parse(node.text)
      rescue JSON::ParserError => e
        failures << "#{rel(path)} ld+json[#{index}]: #{e.message[0, 120]}"
      end
    end
    assert_empty failures
  end

  # compress.html strips every newline, so a // comment swallows the rest of the line.
  def test_no_line_comments_inside_inline_scripts_in_source
    offenders = []
    Dir.glob(File.join(REPO_ROOT, "{_includes,_layouts}", "**", "*.html")).sort.each do |file|
      inside_inline_script = false
      File.readlines(file).each_with_index do |line, index|
        inside_inline_script = true  if line.include?("<script") && !line.include?("src=")
        inside_inline_script = false if line.include?("</script>")
        next unless inside_inline_script
        next unless line.strip.start_with?("//")

        offenders << "#{file.sub("#{REPO_ROOT}/", '')}:#{index + 1}: #{line.strip[0, 60]}"
      end
    end
    assert_empty offenders, "compress.html strips newlines; // swallows the rest of the line"
  end
end
