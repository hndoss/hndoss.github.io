# frozen_string_literal: true

require "test_helper"

# R8 — the suite must run in CI as a blocking gate. continue-on-error is one
# line to re-add and nothing else in this suite would notice; it previously
# hid two broken links for an unknown period.
class CiWorkflowTest < Minitest::Test
  def setup
    @workflow = YAML.load_file(File.join(REPO_ROOT, ".github", "workflows", "ci.yml"))
  end

  def test_no_step_in_any_job_has_continue_on_error
    offenders = []
    jobs.each do |job_name, job|
      Array(job["steps"]).each do |step|
        next unless step.key?("continue-on-error")

        offenders << "#{job_name}: #{step["name"] || step.inspect}"
      end
    end
    assert_empty offenders, "continue-on-error hides failures from the gate: #{offenders.join(", ")}"
  end

  def test_some_job_runs_the_test_suite
    runs_tests = jobs.any? do |_name, job|
      Array(job["steps"]).any? { |step| (step["run"] || "").include?("rake test") }
    end
    assert runs_tests, "no job runs `rake test`"
  end

  def test_workflow_triggers_on_pull_request
    # YAML parses the bare `on:` key as the boolean true, not the string "on".
    triggers = @workflow[true]
    refute_nil triggers, "workflow has no trigger section"
    assert_includes triggers.keys, "pull_request"
  end

  private

  def jobs
    @workflow["jobs"] || {}
  end
end
