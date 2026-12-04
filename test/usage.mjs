/**
 * Skill-usage records: only successful `skill` loads count, and the record is
 * kept per conversation and per turn.
 *
 * Usage: node test/usage.mjs
 */

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const scratch = await mkdtemp(join(tmpdir(), 'dsh-skills-usage-'))
process.env.DSH_HOME = scratch

const { flushUsage, loadUsage, noteSkillCall, settleSkillCall, usageFor } = await import('../bundle/lib/usage.js')

let failures = 0
function check(condition, message) {
  if (condition) return
  failures += 1
  console.error(`FAIL ${message}`)
}

const session = 'session-test'

// 1. A requested skill is not usage until its result says the load worked.
noteSkillCall(session, 'call-1', 3, 'alpha')
check(usageFor(session).names.length === 0, 'a pending call is not usage yet')
settleSkillCall(session, 'call-1', false)
check(usageFor(session).names.length === 0, 'a failed load is not usage')

// 2. A successful load is usage, on the right turn.
noteSkillCall(session, 'call-2', 3, 'alpha')
settleSkillCall(session, 'call-2', true)
noteSkillCall(session, 'call-3', 4, 'beta')
settleSkillCall(session, 'call-3', true)
noteSkillCall(session, 'call-4', 4, 'alpha')
settleSkillCall(session, 'call-4', true)
const all = usageFor(session)
check(all.names.length === 2, `both skills are recorded (${all.names.join(',')})`)
check(all.counts.find((entry) => entry.name === 'alpha')?.count === 2, 'repeat loads are counted')
check(all.turns['3']?.[0] === 'alpha', 'turn 3 keeps its skill')
check(all.turns['4']?.length === 2, 'turn 4 keeps both skills')
check(usageFor(session, { turn: 3 }).names.length === 1, 'a turn filter narrows the list')
check(usageFor(session, { turn: 9 }).names.length === 0, 'an unused turn is empty')

// 3. Unknown call ids are ignored instead of throwing.
settleSkillCall(session, 'nope', true)
check(usageFor(session).names.length === 2, 'an unknown call id changes nothing')

// 4. The log survives a reload.
await flushUsage()
await loadUsage()
check(usageFor(session).names.length === 2, 'the log reloads from disk')

// 5. A second conversation is separate.
noteSkillCall('session-other', 'call-5', 1, 'gamma')
settleSkillCall('session-other', 'call-5', true)
check(usageFor('session-other').names[0] === 'gamma', 'another conversation has its own record')
check(usageFor(session).names.length === 2, 'the first conversation is untouched')

await rm(scratch, { recursive: true, force: true })
console.log(failures === 0 ? 'OK: skill usage counts successful loads only, per conversation and per turn' : `FAILED: ${failures} check(s)`)
process.exit(failures === 0 ? 0 : 1)
