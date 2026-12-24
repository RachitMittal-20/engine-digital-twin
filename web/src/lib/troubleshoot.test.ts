// troubleshootReducer (lib/troubleshoot.ts): start, answer, failure, and results that arrive for an abandoned walk.
import { describe, expect, it } from 'vitest'
import type { TroubleshootSession } from '../api/types'
import { canAnswer, initialTroubleshoot, troubleshootReducer, type TroubleshootState } from './troubleshoot'

const session = (over: Partial<TroubleshootSession> = {}): TroubleshootSession => ({
  sessionId: 's1', engineId: 7, component: 'Hpc', title: 'HPC', status: 'InProgress', asOfCycle: 120, autoAnswered: 1, disclaimer: 'Illustrative',
  steps: [], pending: { nodeId: 'hpc-2', check: 'Is T30 high?', why: 'w', expected: 'e' }, outcome: null, ...over,
})

const run = (actions: Parameters<typeof troubleshootReducer>[1][], from: TroubleshootState = initialTroubleshoot) =>
  actions.reduce(troubleshootReducer, from)

describe('troubleshootReducer', () => {
  it('goes idle -> starting -> ready, and the walk can then be answered', () => {
    const starting = run([{ type: 'start', key: 'a' }])
    expect(starting.phase).toBe('starting')
    const ready = run([{ type: 'started', key: 'a', session: session() }], starting)
    expect(ready.phase).toBe('ready')
    expect(canAnswer(ready)).toBe(true)
  })

  it('blocks a second answer while one is in flight', () => {
    const answering = run([{ type: 'start', key: 'a' }, { type: 'started', key: 'a', session: session() }, { type: 'answer', key: 'a' }])
    expect(answering.phase).toBe('answering')
    expect(canAnswer(answering)).toBe(false)
  })

  it('cannot answer a finished walk', () => {
    const done = run([{ type: 'start', key: 'a' }, { type: 'started', key: 'a', session: session({ status: 'Complete', pending: null }) }])
    expect(canAnswer(done)).toBe(false)
  })

  it('ignores results that belong to a walk the user left', () => {
    const second = run([{ type: 'start', key: 'a' }, { type: 'start', key: 'b' }])
    expect(troubleshootReducer(second, { type: 'started', key: 'a', session: session() })).toBe(second)
    expect(troubleshootReducer(second, { type: 'failed', key: 'a', message: 'late' })).toBe(second)
  })

  it('keeps the session on screen when an answer fails, and clears the error on the next success', () => {
    const failed = run([
      { type: 'start', key: 'a' }, { type: 'started', key: 'a', session: session() }, { type: 'answer', key: 'a' },
      { type: 'failed', key: 'a', message: 'session expired' },
    ])
    expect(failed.phase).toBe('error')
    expect(failed.session).not.toBeNull()
    expect(failed.error).toBe('session expired')
    expect(run([{ type: 'answered', key: 'a', session: session({ asOfCycle: 121 }) }], failed).error).toBeNull()
  })

  it('reset returns to the start state', () => {
    expect(run([{ type: 'start', key: 'a' }, { type: 'reset' }])).toBe(initialTroubleshoot)
  })
})
