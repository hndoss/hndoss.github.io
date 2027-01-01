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

  def test_deploy_runs_the_test_suite_before_the_upload
    assert_operator deploy_step_index("rake test"), :<, deploy_upload_index
  end

  def test_deploy_runs_htmlproofer_before_the_upload
    assert_operator deploy_step_index("htmlproofer"), :<, deploy_upload_index
  end

  def test_deploy_gates_cannot_be_skipped
    steps = deploy_build_steps.first(deploy_upload_index)
    offenders = steps.select { |step| step.key?("continue-on-error") || step.key?("if") }

    assert_empty offenders.map { |step| step["name"] || step.inspect }
    assert_equal "build", deploy_workflow["jobs"]["deploy"]["needs"]
  end

  private

  def deploy_workflow
    @deploy_workflow ||= YAML.load_file(File.join(REPO_ROOT, ".github", "workflows", "deploy.yml"))
  end

  def deploy_build_steps
    deploy_workflow["jobs"]["build"]["steps"]
  end

  def deploy_step_index(command)
    index = deploy_build_steps.index { |step| (step["run"] || "").include?(command) }
    refute_nil index, "deploy.yml has no step running `#{command}`"
    index
  end

  def deploy_upload_index
    index = deploy_build_steps.index { |step| (step["uses"] || "").start_with?("actions/upload-pages-artifact") }
    refute_nil index, "deploy.yml has no Pages upload step"
    index
  end

  def jobs
    @workflow["jobs"] || {}
  end
end
