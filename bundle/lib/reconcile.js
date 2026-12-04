/**
 * One shared read of "the tree plus what is actually installed".
 *
 * Both the HTTP surface and the publishing provider go through here, so a read
 * can never observe an empty tree and treat every installed skill as unmapped
 * (which would publish all of them with the default flags). Reconciliation is
 * coalesced per working-directory set: several concurrent catalog builds share
 * one pass instead of racing to create the same default groups.
 *
 * @module dsh-skills-manager/reconcile
 */

import { discoverSkills, sources } from './skills.js'
import { PROJECT_GROUP, PROJECT_GROUP_NOTE } from './roots.js'
import { newGroupId, readTree, writeTree } from './tree.js'

const pending = new Map()

/**
 * Read the tree and discovery, then materialize default groups and memberships.
 * @param cwds - working directories whose project roots should be discovered.
 * @returns The reconciled tree and the discovered skills.
 */
export function loadManaged(cwds = []) {
  const key = cacheKey(cwds)
  const running = pending.get(key)
  if (running !== undefined) return running
  const promise = run(cwds).finally(() => {
    pending.delete(key)
  })
  pending.set(key, promise)
  return promise
}

function cacheKey(cwds) {
  const list = Array.isArray(cwds) ? cwds : []
  return [...new Set(list.map((cwd) => String(cwd)).filter((cwd) => cwd !== ''))].sort().join('\u0000')
}

async function run(cwds) {
  const [tree, discovered] = await Promise.all([readTree(), discoverSkills(cwds)])
  if (reconcile(tree, discovered)) await writeTree(tree)
  return { tree, discovered }
}

/** Create default groups, adopt unassigned skills, drop vanished ones. */
function reconcile(tree, discovered) {
  let changed = false
  const needsHome = discovered.skills.filter((skill) => {
    const entry = tree.skills[skill.name]
    if (entry === undefined) return true
    return entry.groupId === null && entry.adopted !== true
  })
  const neededSources = new Set(needsHome.map((skill) => skill.source))
  for (const { source, group } of managedSourceList()) {
    if (!neededSources.has(source)) continue
    // A source group may have been dragged elsewhere on purpose; do not grow a
    // second empty group with the same name next to it.
    if (groupNamed(tree, group) !== undefined) continue
    const id = newGroupId()
    tree.groups[id] = {
      id,
      name: group,
      parentId: null,
      order: nextOrder(tree, null),
      note: group === PROJECT_GROUP ? PROJECT_GROUP_NOTE : null,
      enabled: null,
      // The .NET set stays out of fresh conversations until asked for.
      auto: source === 'dotnet' ? false : null,
      scope: null,
    }
    changed = true
  }
  for (const skill of needsHome) {
    const entry = tree.skills[skill.name]
    const group = groupNamed(tree, defaultGroup(skill.source))
    if (group === undefined) continue
    tree.skills[skill.name] = {
      name: skill.name,
      groupId: group.id,
      source: skill.source,
      adopted: true,
      // A project skill defaults to its own workspace, so adopting it never
      // publishes it into conversations that live somewhere else.
      enabled: entry?.enabled ?? null,
      auto: entry?.auto ?? null,
      scope: entry?.scope ?? skill.scopeDefault ?? null,
    }
    changed = true
  }
  // Already-adopted skills keep their placement, including a deliberate "ungrouped".
  for (const entry of Object.values(tree.skills)) {
    if (entry.adopted === true) continue
    entry.adopted = true
    changed = true
  }
  const known = new Set(discovered.skills.map((skill) => skill.name))
  for (const [skillName, entry] of Object.entries(tree.skills)) {
    if (known.has(skillName)) continue
    // Project skills belong to one workspace each: this read may not have
    // scanned that workspace, so a missing name is not proof of removal.
    if (typeof entry.source === 'string' && entry.source.startsWith('project-')) continue
    delete tree.skills[skillName]
    changed = true
  }
  return changed
}

function managedSourceList() {
  // Import lazily to keep this module's top-level free of async work.
  return [
    { source: 'managed', group: '本地导入' },
    { source: 'dotnet', group: 'dotnet' },
    { source: 'project-dsh', group: PROJECT_GROUP },
    { source: 'project-agents', group: PROJECT_GROUP },
  ]
}

function defaultGroup(source) {
  return managedSourceList().find((entry) => entry.source === source)?.group ?? '本地导入'
}

/** A group by name, preferring a root-level one; the tree may have moved it elsewhere. */
function groupNamed(tree, name) {
  return rootGroupNamed(tree, name) ?? Object.values(tree.groups).find((group) => group.name === name)
}

function rootGroupNamed(tree, name) {
  return Object.values(tree.groups).find((group) => group.parentId === null && group.name === name)
}

/** The next sibling order under one parent. */
export function nextOrder(tree, parentId) {
  const siblings = Object.values(tree.groups).filter((group) => group.parentId === parentId)
  return siblings.reduce((max, group) => Math.max(max, group.order), -1) + 1
}
