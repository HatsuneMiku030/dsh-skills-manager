/**
 * The group tree and how a skill's effective flags are resolved.
 *
 * Two different inheritance rules, on purpose:
 * - `enabled` is strict: one disabled ancestor disables the whole subtree, and a
 *   child cannot re-enable itself below it. "Turn this group off" must mean all
 *   of it, which is the batch gesture the UI offers.
 * - `auto` and `scope` take the nearest explicit value, so a child can opt in or
 *   out of a default without redefining the whole branch.
 *
 * @module dsh-skills-manager/tree
 */

import { paths, readJson, writeJson } from './state.js'

const GROUP_ID = /^g-[a-z0-9]{6,}$/
const ROOT_DEFAULTS = { enabled: true, auto: true, scope: 'global' }

/** An empty tree. */
export function emptyTree() {
  return { version: 1, groups: {}, skills: {} }
}

/** Read the tree, tolerating a missing or malformed file. */
export async function readTree() {
  return normalizeTree(await readJson(paths().treePath, undefined))
}

/** Replace the tree. */
export async function writeTree(tree) {
  await writeJson(paths().treePath, { version: 1, groups: tree.groups, skills: tree.skills })
}

/** Coerce a stored document into the current shape. */
export function normalizeTree(document) {
  const groups = {}
  for (const [id, value] of Object.entries(document?.groups ?? {})) {
    if (!GROUP_ID.test(id) || value === null || typeof value !== 'object') continue
    groups[id] = {
      id,
      name: typeof value.name === 'string' && value.name.trim() !== '' ? value.name.trim() : id,
      parentId: typeof value.parentId === 'string' && GROUP_ID.test(value.parentId) ? value.parentId : null,
      order: Number.isFinite(value.order) ? value.order : 0,
      note: typeof value.note === 'string' && value.note.trim() !== '' ? value.note.trim() : null,
      enabled: booleanOrNull(value.enabled),
      auto: booleanOrNull(value.auto),
      scope: scopeOrNull(value.scope),
    }
  }
  // A dangling parent becomes a root so the tree always renders.
  for (const group of Object.values(groups)) {
    if (group.parentId !== null && groups[group.parentId] === undefined) group.parentId = null
  }
  breakCycles(groups)
  const skills = {}
  for (const [name, value] of Object.entries(document?.skills ?? {})) {
    if (value === null || typeof value !== 'object') continue
    skills[name] = {
      name,
      groupId: typeof value.groupId === 'string' && groups[value.groupId] !== undefined ? value.groupId : null,
      // Where the skill came from; project skills keep their entry alive while
      // another workspace is being read (see reconcile.js).
      source: typeof value.source === 'string' && value.source !== '' ? value.source : null,
      // Set once the default group has been chosen for this skill. A later
      // ungrouped state is then the user's choice, not something to re-adopt.
      adopted: value.adopted === true,
      enabled: booleanOrNull(value.enabled),
      auto: booleanOrNull(value.auto),
      scope: scopeOrNull(value.scope),
    }
  }
  return { version: 1, groups, skills }
}

/** Read the per-conversation selections. */
export async function readSessions() {
  const document = await readJson(paths().sessionsPath, undefined)
  const sessions = {}
  for (const [id, value] of Object.entries(document?.sessions ?? {})) {
    if (typeof id !== 'string' || value === null || typeof value !== 'object') continue
    if (value.mode === 'custom') {
      sessions[id] = { mode: 'custom', skills: Array.isArray(value.skills) ? value.skills.filter((name) => typeof name === 'string') : [] }
    } else {
      sessions[id] = { mode: 'auto' }
    }
  }
  return sessions
}

/** Replace the per-conversation selections. */
export async function writeSessions(sessions) {
  await writeJson(paths().sessionsPath, { version: 1, sessions })
}

/** Root-to-node chain of groups, guarding against cycles. */
export function groupChain(tree, groupId) {
  const chain = []
  const seen = new Set()
  let current = tree.groups[groupId]
  while (current !== undefined && !seen.has(current.id)) {
    seen.add(current.id)
    chain.unshift(current)
    current = current.parentId === null ? undefined : tree.groups[current.parentId]
  }
  return chain
}

/** Resolved flags for one group. */
export function groupFlags(tree, groupId) {
  const chain = groupChain(tree, groupId)
  const node = chain[chain.length - 1]
  const enabled = !chain.some((group) => group.enabled === false)
  return {
    enabled,
    auto: nearest(node === undefined ? undefined : [node], 'auto', ROOT_DEFAULTS.auto, chain),
    scope: nearest(node === undefined ? undefined : [node], 'scope', ROOT_DEFAULTS.scope, chain),
  }
}

/** Resolved flags for one skill name. */
export function skillFlags(tree, skillName) {
  const node = tree.skills[skillName]
  if (node === undefined) return { ...ROOT_DEFAULTS }
  const chain = node.groupId === null ? [] : groupChain(tree, node.groupId)
  const enabled = !(chain.some((group) => group.enabled === false) || node.enabled === false)
  return {
    enabled,
    auto: nearest([node], 'auto', ROOT_DEFAULTS.auto, chain),
    scope: nearest([node], 'scope', ROOT_DEFAULTS.scope, chain),
  }
}

/** Nearest explicit value from the node up through its ancestors. */
function nearest(nodes, key, fallback, chain = []) {
  for (const node of nodes) {
    if (node !== undefined && node[key] !== null) return node[key]
  }
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    if (chain[index][key] !== null) return chain[index][key]
  }
  return fallback
}

/**
 * Whether a scope applies to a working directory.
 * @param scope - `global` or `workspace:<absolute path>`.
 * @param cwd - the conversation's working directory.
 */
export function scopeMatches(scope, cwd) {
  if (scope === 'global') return true
  if (typeof scope !== 'string' || !scope.startsWith('workspace:')) return true
  if (typeof cwd !== 'string' || cwd === '') return false
  const root = normalizePath(scope.slice('workspace:'.length))
  const here = normalizePath(cwd)
  return here === root || here.startsWith(`${root}/`)
}

/**
 * The skill names published to one conversation.
 * @param input - tree, discovered skills, working directory, and the session's selection.
 * @returns Names sorted like the discovery order.
 */
export function effectiveSkills(input) {
  const { tree, discovered, cwd, selection } = input
  const eligible = discovered.filter((skill) => {
    const flags = skillFlags(tree, skill.name)
    return flags.enabled && scopeMatches(flags.scope, cwd)
  })
  if (selection !== undefined && selection.mode === 'custom') {
    const picked = new Set(selection.skills)
    return eligible.filter((skill) => picked.has(skill.name)).map((skill) => skill.name)
  }
  return eligible.filter((skill) => skillFlags(tree, skill.name).auto).map((skill) => skill.name)
}

/**
 * Move several groups and/or skills into one group in a single step.
 *
 * Groups cannot move under themselves or their own descendants. Skills always
 * land directly in the target group; `targetId: null` means the top level for
 * groups and "ungrouped" for skills.
 *
 * @param tree - the group tree, mutated in place.
 * @param input - selected group ids, selected skill names, and the target.
 * @returns The number moved, or an error string.
 */
export function moveNodes(tree, input) {
  const targetId = input?.targetId === undefined ? null : input.targetId
  const groupIds = [...new Set(Array.isArray(input?.groupIds) ? input.groupIds : [])]
  const skillNames = [...new Set(Array.isArray(input?.skillNames) ? input.skillNames : [])]
  if (groupIds.length === 0 && skillNames.length === 0) return { error: 'nothing selected' }
  if (targetId !== null && tree.groups[targetId] === undefined) return { error: 'unknown group' }
  for (const id of groupIds) if (tree.groups[id] === undefined) return { error: 'unknown group' }
  for (const name of skillNames) if (tree.skills[name] === undefined) return { error: 'unknown skill' }
  const banned = new Set(groupIds)
  let changed = true
  while (changed) {
    changed = false
    for (const group of Object.values(tree.groups)) {
      if (group.parentId !== null && banned.has(group.parentId) && !banned.has(group.id)) {
        banned.add(group.id)
        changed = true
      }
    }
  }
  if (targetId !== null && banned.has(targetId)) return { error: 'a group cannot move under itself or its descendants' }
  let order = nextOrder(tree, targetId)
  for (const id of groupIds) {
    tree.groups[id].parentId = targetId
    tree.groups[id].order = order
    order += 1
  }
  for (const name of skillNames) tree.skills[name].groupId = targetId
  return { moved: groupIds.length + skillNames.length }
}

/** The group ids that are legal parents for `groupId` (it cannot move under itself or its descendants). */
export function legalParents(tree, groupId) {
  const banned = new Set([groupId])
  let changed = true
  while (changed) {
    changed = false
    for (const group of Object.values(tree.groups)) {
      if (group.parentId !== null && banned.has(group.parentId) && !banned.has(group.id)) {
        banned.add(group.id)
        changed = true
      }
    }
  }
  return Object.values(tree.groups).filter((group) => !banned.has(group.id)).sort(byOrder)
}

/** The next sibling order under one parent. */
export function nextOrder(tree, parentId) {
  const siblings = Object.values(tree.groups).filter((group) => group.parentId === parentId)
  return siblings.reduce((max, group) => Math.max(max, group.order), -1) + 1
}

/** Sort helper for sibling groups. */
export function byOrder(left, right) {
  return left.order - right.order || left.name.localeCompare(right.name)
}

/** Stable id for a new group. */
export function newGroupId() {
  return `g-${Math.random().toString(36).slice(2, 10)}`
}

function booleanOrNull(value) {
  return value === true ? true : value === false ? false : null
}

function scopeOrNull(value) {
  if (value === 'global') return 'global'
  if (typeof value === 'string' && value.startsWith('workspace:') && value.length > 'workspace:'.length) return value
  return null
}

function normalizePath(path) {
  return path.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()
}

function breakCycles(groups) {
  const done = new Set()
  for (const group of Object.values(groups)) {
    const path = []
    let current = group
    while (current !== undefined && !done.has(current.id)) {
      if (path.includes(current.id)) {
        current.parentId = null
        break
      }
      path.push(current.id)
      current = current.parentId === null ? undefined : groups[current.parentId]
    }
    for (const id of path) done.add(id)
  }
}
