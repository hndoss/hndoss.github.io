# frozen_string_literal: true

require "open3"
require "tempfile"

module JavaScript
  module_function

  # Returns nil when `source` parses, or a one-line error description when it does not.
  def syntax_error(source)
    Tempfile.create(["inline", ".js"]) do |file|
      file.write(source)
      file.flush
      output, status = Open3.capture2e("node", "--check", file.path)
      return nil if status.success?

      return output.lines.grep(/Error/).first&.strip || output.strip[0, 160]
    end
  end

  def available?
    _out, status = Open3.capture2e("node", "--version")
    status.success?
  rescue Errno::ENOENT
    false
  end
end
