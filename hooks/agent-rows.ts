// Draws the agent panel's rows with claude_status.py, so they follow the
// theme, bar style and effort format of the main bar.
import type { Register } from 'claude-code'

type Task = {
  id: string
  name?: string
  agentType: string
  status: string
  model?: string
  effort?: string | number
  tokenCount: number
  contextWindowSize?: number
  startTime: number
}

type Batch = { tasks: Task[]; rows: Promise<Map<string, string>> }

// Rows are asked for one by one, but at the same moment: wait this long and
// one Python run draws them all.
const BATCH_MS = 25
const TIMEOUT_MS = 3000
// On Windows `python3` can be the Microsoft Store stub, which exits non-zero.
const PYTHONS = ['python3', 'python']

export const register: Register = on => {
  let batch: Batch | undefined
  let python: string | undefined

  on('ui.render', { component: 'AgentRow' }, async ($, e, next) => {
    const p = e.props
    // `body` arrives set when a subagentStatusLine in settings.json draws the row.
    if (p.body !== undefined || p.isHidden) return next(e)

    // Installing the plugin is not enough: the rows come with the status line.
    const bar = await $.settings.read({ key: 'statusLine' })
    if (!JSON.stringify(bar ?? '').includes('claude_status.py')) return next(e)

    // Inline because older Claude Code versions refuse a module that passes `$` on.
    const draw = async (tasks: Task[]) => {
      const stdin = JSON.stringify({ tasks, columns: p.columns })
      for (const exe of python ? [python] : PYTHONS) {
        try {
          const { exitCode, stdout } = await $.process.run(
            [exe, `${$.plugin.root}/claude_status.py`, '--subagent-status-line'],
            { stdin, timeoutMs: TIMEOUT_MS },
          )
          if (exitCode !== 0) continue
          const rows = new Map<string, string>()
          for (const line of stdout.split('\n')) {
            if (!line.trim()) continue
            const { id, content } = JSON.parse(line)
            rows.set(id, content)
          }
          python = exe
          return rows
        } catch {
          // Not installed, too slow or not our output: try the next one.
        }
      }
      return new Map<string, string>()
    }

    if (!batch) {
      const tasks: Task[] = []
      batch = {
        tasks,
        rows: $.clock.sleep(BATCH_MS).then(() => {
          batch = undefined
          return draw(tasks)
        }),
      }
    }
    batch.tasks.push({
      id: p.id,
      name: p.name,
      agentType: p.type,
      status: p.taskStatus,
      model: p.model,
      effort: p.effort,
      tokenCount: p.tokenCount,
      contextWindowSize: p.contextWindowSize,
      startTime: p.startTime,
    })
    const body = (await batch.rows).get(p.id)
    return next(body ? { ...e, props: { ...p, body } } : e)
  })
}
