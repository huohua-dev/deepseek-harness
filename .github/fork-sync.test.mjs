/** Exercise the scheduled workflow's shell steps with a credential-free GitHub stub. */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { load } from 'js-yaml'

const workflow = load(readFileSync(new URL('./workflows/fork-sync-upstream.yml', import.meta.url), 'utf8'))
const steps = workflow.jobs.sync.steps
const stub = `
gh() {
  case "$*" in
    *merge-upstream*)
      if [ "$SCENARIO" = conflict ]; then echo 'merge conflict' >&2; return 1; fi
      echo '{"message":"sync complete"}' ;;
    *) echo "Unexpected gh arguments: $*" >&2; return 2 ;;
  esac
}
`

function execute(scenario) {
  const result = spawnSync('bash', ['-c', `${stub}\n${steps.map(step => step.run).join('\n')}`], {
    env: { ...process.env, GH_TOKEN: '', GH_REPO: 'owner/fork', SCENARIO: scenario },
    encoding: 'utf8', timeout: 10_000,
  })
  assert.equal(result.error, undefined)
  assert.equal(result.signal, null)
  return result
}

test('schedules only the fork with bounded serialized writes and no stored credentials', () => {
  assert.deepEqual(workflow.on.schedule, [{ cron: '23 * * * *' }])
  assert.ok(Object.hasOwn(workflow.on, 'workflow_dispatch'))
  assert.deepEqual(workflow.permissions, { contents: 'write' })
  assert.equal(workflow.concurrency['cancel-in-progress'], false)
  assert.equal(workflow.jobs.sync.if, "github.repository == 'huohua-dev/deepseek-harness'")
  assert.equal(workflow.jobs.sync['timeout-minutes'], 10)
  assert.equal(workflow.jobs.sync.env.GH_TOKEN, '${{ github.token }}')
  assert.ok(steps.every(step => !step['continue-on-error'] && step.shell === 'bash'))
})

test('merges upstream without dispatching a build', () => {
  const result = execute('clean')
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /sync complete/u)
})

test('a merge conflict fails visibly', () => {
  const result = execute('conflict')
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /merge conflict/u)
})
