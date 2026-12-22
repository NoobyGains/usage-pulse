// Run: claude plugin test .
import { expect, test } from 'claude-code/testing'

const OURS = { type: 'command', command: 'python3 /x/claude_status.py' }

const agent = (id: string, extra = {}) => ({
  plugin: 'usage-pulse',
  component: 'AgentRow',
  surface: 'terminal',
  requestId: id,
  props: {
    id, description: 'd', type: 'Explore', status: 'running', kind: 'local_agent',
    taskStatus: 'running', label: 'd', startTime: 1, cwd: '/', tokenCount: 10,
    tokenSamples: [10] as number[], hasRow: true, rowIds: ['a', 'b'] as string[], columns: 80, isHidden: false,
    ...extra,
  },
}) as const

// Stands for the engine beneath the mod; `run` answers each Python call.
const engine = (on: any, statusLine: unknown, run: (argv: string[], tasks: any[]) => any) => {
  const seen = { runs: 0, bodies: {} as Record<string, string | undefined> }
  on('settings.read', () => ({ value: { statusLine } }))
  on('clock.sleep', async () => ({ value: undefined }))
  on('process.run', (_: any, e: any) => {
    seen.runs += 1
    const out = run([...e.argv], JSON.parse(e.stdin ?? e.init?.stdin).tasks)
    return { value: { stderr: '', isStdoutTruncated: false, isStderrTruncated: false, ...out } }
  })
  on('ui.render', { component: 'AgentRow' }, ($: any, e: any) => {
    seen.bodies[e.props.id] = e.props.body
    const { Text } = $.ui.resolve(e)
    return h(Text, {}, e.props.body ?? 'engine')
  })
  return seen
}

const rows = (_: string[], tasks: any[]) => ({
  exitCode: 0,
  stdout: tasks.map(t => JSON.stringify({ id: t.id, content: `row ${t.id} ${t.agentType}` })).join('\n'),
})

test('rows asked for together share one Python run', async ($, on) => {
  const seen = engine(on, OURS, rows)
  await Promise.all([$.ui.mount(agent('a')), $.ui.mount(agent('b'))])
  expect(seen.bodies).toEqual({ a: 'row a Explore', b: 'row b Explore' })
  expect(seen.runs).toBe(1)
})

test('python is tried when python3 does not work', async ($, on) => {
  const seen = engine(on, OURS, (argv, tasks) =>
    argv[0] === 'python3' ? { exitCode: 49, stdout: '' } : rows(argv, tasks))
  await $.ui.mount(agent('a'))
  expect(seen.bodies.a).toBe('row a Explore')
})

test("broken output leaves the engine's row", async ($, on) => {
  const seen = engine(on, OURS, () => ({ exitCode: 0, stdout: 'Traceback' }))
  await $.ui.mount(agent('a'))
  expect(seen.bodies.a).toBe(undefined)
})

test('without our status line the row is left alone', async ($, on) => {
  const seen = engine(on, { type: 'command', command: 'other.sh' }, rows)
  await $.ui.mount(agent('a'))
  expect(seen.bodies.a).toBe(undefined)
  expect(seen.runs).toBe(0)
})

test('a row that settings already draw is left alone', async ($, on) => {
  const seen = engine(on, OURS, rows)
  await $.ui.mount(agent('a', { body: 'mine' }))
  expect(seen.bodies.a).toBe('mine')
  expect(seen.runs).toBe(0)
})
