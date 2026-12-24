// State of one guided-troubleshooting walk on the Engine page (ADR-0037), as a reducer so the awkward cases (a slow
// answer arriving after the user changed component, a stale step, an expired session) are plain, tested functions.
// The server owns the walk (GET starts a session, POST answers its pending step); this only tracks what the panel shows.
// `key` names the walk ("<engine>:<component>:<n>"); an answer that carries an older key is ignored.
import type { TroubleshootSession } from '../api/types'

export type TroubleshootPhase = 'idle' | 'starting' | 'ready' | 'answering' | 'error'

export interface TroubleshootState {
  phase: TroubleshootPhase
  /** The latest session from the server; kept through an error so the steps stay on screen. */
  session: TroubleshootSession | null
  error: string | null
  /** Identifies the walk in progress. Results for any other key are dropped. */
  key: string
}

export const initialTroubleshoot: TroubleshootState = { phase: 'idle', session: null, error: null, key: '' }

export type TroubleshootAction =
  | { type: 'start'; key: string }
  | { type: 'started'; key: string; session: TroubleshootSession }
  | { type: 'answer'; key: string }
  | { type: 'answered'; key: string; session: TroubleshootSession }
  | { type: 'failed'; key: string; message: string }
  | { type: 'reset' }

export function troubleshootReducer(state: TroubleshootState, action: TroubleshootAction): TroubleshootState {
  switch (action.type) {
    case 'start':
      return { phase: 'starting', session: null, error: null, key: action.key }
    case 'started':
    case 'answered':
      if (action.key !== state.key) return state // a walk the user has already left
      return { ...state, phase: 'ready', session: action.session, error: null }
    case 'answer':
      return state.phase === 'ready' && state.key === action.key ? { ...state, phase: 'answering', error: null } : state
    case 'failed':
      return action.key === state.key ? { ...state, phase: 'error', error: action.message } : state
    case 'reset':
      return initialTroubleshoot
  }
}

/** True when the walk can go on: a session exists, is not complete, and no request is in flight. */
export const canAnswer = (state: TroubleshootState): boolean =>
  state.phase === 'ready' && state.session !== null && state.session.pending !== null

/** The walk cannot be resumed (session expired or its step moved on): the only way forward is to start again. */
export const mustRestart = (state: TroubleshootState): boolean => state.phase === 'error' && state.session !== null && state.session.status === 'InProgress'
