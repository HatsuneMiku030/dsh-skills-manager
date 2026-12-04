/**
 * Which skills a conversation actually used.
 *
 * The Host learns this from Session events, not from provider bookkeeping: the
 * model loading a skill is a `tool/call` with `name: "skill"` and a JSON
 * `arguments` payload carrying the skill name. Records are kept per conversation
 * and per turn, capped, and flushed on a short debounce so a turn with several
 * calls does not rewrite the file for each one.
 *
 * @module dsh-skills-manager/usage
 */

import { join } from 'node:path'
import { paths, readJson, writeJson } from './state.js'

/** Newest events kept per conversation; enough for a long working session. */
const CAP = 400

let store = { version: 1, sessions: {} }
let timer
let writing

/** Load the usage log once, ignoring a missing or malformed file. */
export async function loadUsage() {
  const document = await readJson(join(paths().dataDir, 'usage.json'), undefined)
  const sessions = {}
  for (const [sessionId, value] of Object.entries(document?.sessions ?? {})) {
    if (typeof sessionId !== 'string' || sessionId === '' || !Array.isArray(value?.events)) continue
    sessions[sessionId] = {
      events: value.events.filter((event) => event !== null && typeof event === 'object'
        && typeof event.name === 'string' && Number.isFinite(event.turn)).slice(-CAP),
    }
  }
  store = { version: 1, sessions }
}

/**
 * Record one skill load.
 * @param sessionId - conversation that loaded it.
 * @param turn - turn number the call belongs to.
 * @param name - skill name.
 */
export function recordSkillUsage(sessionId, turn, name) {
  if (typeof sessionId !== 'string' || sessionId === '') return
  if (typeof name !== 'string' || name === '' || !Number.isFinite(turn)) return
  const entry = store.sessions[sessionId] ?? { events: [] }
  store.sessions[sessionId] = entry
  entry.events.push({ name, turn, at: new Date().toISOString() })
  if (entry.events.length > CAP) entry.events.splice(0, entry.events.length - CAP)
  schedule()
}

/** Write the log soon, coalescing a burst of calls into one write. */
function schedule() {
  if (timer !== undefined) return
  timer = setTimeout(() => {
    timer = undefined
    void flushUsage()
  }, 1200)
  if (typeof timer.unref === 'function') timer.unref()
}

/** Persist the log now. */
export async function flushUsage() {
  if (writing !== undefined) return writing
  writing = writeJson(join(paths().dataDir, 'usage.json'), store).finally(() => { writing = undefined })
  return writing
}

/** Drop a pending debounced write (plugin teardown, tests). */
export function cancelUsageFlush() {
  if (timer === undefined) return
  clearTimeout(timer)
  timer = undefined
}

/**
 * Summarise one conversation's usage.
 * @param sessionId - conversation id.
 * @param options - optional turn; when set, only that turn's skills.
 * @returns Distinct skill names in first-use order, plus per-name counts.
 */
export function usageFor(sessionId, options = {}) {
  const events = store.sessions[sessionId]?.events ?? []
  const scoped = Number.isFinite(options.turn) ? events.filter((event) => event.turn === options.turn) : events
  const counts = new Map()
  const turns = {}
  for (const event of scoped) {
    counts.set(event.name, (counts.get(event.name) ?? 0) + 1)
    const list = turns[event.turn] ?? []
    if (!list.includes(event.name)) list.push(event.name)
    turns[event.turn] = list
  }
  return {
    names: [...counts.keys()],
    counts: [...counts.entries()].map(([name, count]) => ({ name, count })),
    turns,
  }
}

/**
 * Skill loads that have been requested but not settled yet, per conversation.
 * A failed load ("unknown or no longer available") must not count as usage, so
 * the record is written from the matching tool result instead of the call.
 */
const pending = new Map()

/**
 * Remember a `skill` tool call until its result arrives.
 * @param sessionId - conversation id.
 * @param callId - tool call identity pairing call with result.
 * @param turn - turn number.
 * @param name - skill name from the call arguments.
 */
export function noteSkillCall(sessionId, callId, turn, name) {
  if (typeof sessionId !== 'string' || sessionId === '' || typeof callId !== 'string') return
  if (typeof name !== 'string' || name === '' || !Number.isFinite(turn)) return
  const calls = pending.get(sessionId) ?? new Map()
  pending.set(sessionId, calls)
  calls.set(callId, { turn, name })
  if (calls.size > 40) {
    const oldest = calls.keys().next()
    if (oldest.done !== true) calls.delete(oldest.value)
  }
}

/**
 * Settle a `skill` tool call: a successful result records the usage.
 * @param sessionId - conversation id.
 * @param callId - tool call identity.
 * @param ok - whether the tool reported success.
 */
export function settleSkillCall(sessionId, callId, ok) {
  if (typeof sessionId !== 'string' || typeof callId !== 'string') return
  const calls = pending.get(sessionId)
  if (calls === undefined) return
  const call = calls.get(callId)
  if (call === undefined) return
  calls.delete(callId)
  if (calls.size === 0) pending.delete(sessionId)
  if (ok) recordSkillUsage(sessionId, call.turn, call.name)
}

/** Drop one conversation's log (used when its selection is replaced). */
export function clearUsage(sessionId) {
  delete store.sessions[sessionId]
  pending.delete(sessionId)
  schedule()
}
