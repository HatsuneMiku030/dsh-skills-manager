/**
 * Model checks for the group tree: inheritance rules, scope matching, and the
 * effective set for one conversation.
 *
 * Usage: node test/tree.mjs
 */

import {
  effectiveSkills,
  emptyTree,
  groupFlags,
  legalParents,
  normalizeTree,
  scopeMatches,
  skillFlags,
} from '../bundle/lib/tree.js'

let failures = 0
function check(condition, message) {
  if (condition) return
  failures += 1
  console.error(`FAIL ${message}`)
}

/** Build a tree from a compact literal. */
function tree(groups, skills) {
  return normalizeTree({ version: 1, groups, skills })
}

const discovered = [
  { name: 'alpha', source: 'managed', directory: 'A' },
  { name: 'beta', source: 'managed', directory: 'B' },
  { name: 'gamma', source: 'dotnet', directory: 'C' },
]

// 1. Empty tree: everything is on, global, not in a conversation.
const blank = emptyTree()
check(skillFlags(blank, 'alpha').enabled === true, 'an unmapped skill is enabled by default')
check(skillFlags(blank, 'alpha').auto === true, 'an unmapped skill is automatic by default')
check(skillFlags(blank, 'alpha').scope === 'global', 'an unmapped skill is global by default')
check(effectiveSkills({ tree: blank, discovered, cwd: '/w', selection: undefined }).length === 3, 'auto mode publishes every eligible skill')

// 2. enabled is strict: one disabled ancestor silences the subtree, and a child
// cannot re-enable itself below it.
const strict = tree(
  { 'g-aaaaaa': { id: 'g-aaaaaa', name: 'root', parentId: null, enabled: false, auto: null, scope: null },
    'g-bbbbbb': { id: 'g-bbbbbb', name: 'child', parentId: 'g-aaaaaa', enabled: true, auto: null, scope: null } },
  { alpha: { name: 'alpha', groupId: 'g-bbbbbb', enabled: true, auto: null, scope: null } },
)
check(groupFlags(strict, 'g-bbbbbb').enabled === false, 'a disabled ancestor disables the child group')
check(skillFlags(strict, 'alpha').enabled === false, 'a disabled ancestor disables the skill even with an explicit true')
check(effectiveSkills({ tree: strict, discovered, cwd: '/w', selection: undefined }).length === 2, 'the disabled branch is not published')

// 3. auto and scope take the nearest explicit value.
const nearest = tree(
  { 'g-aaaaaa': { id: 'g-aaaaaa', name: 'root', parentId: null, enabled: null, auto: false, scope: 'global' },
    'g-bbbbbb': { id: 'g-bbbbbb', name: 'child', parentId: 'g-aaaaaa', enabled: null, auto: true, scope: 'workspace:C:\\repo' } },
  { alpha: { name: 'alpha', groupId: 'g-bbbbbb', enabled: null, auto: null, scope: null },
    beta: { name: 'beta', groupId: 'g-bbbbbb', enabled: null, auto: false, scope: 'global' } },
)
check(groupFlags(nearest, 'g-bbbbbb').auto === true, 'the nearest auto wins over the ancestor')
check(skillFlags(nearest, 'alpha').auto === true, 'a skill inherits the nearest auto')
check(skillFlags(nearest, 'beta').auto === false, 'a skill override wins over its group')
check(skillFlags(nearest, 'alpha').scope === 'workspace:C:\\repo', 'a skill inherits the nearest scope')
check(skillFlags(nearest, 'beta').scope === 'global', 'a skill scope override wins')

// 4. Scope matching, including Windows separators and case.
check(scopeMatches('global', 'C:\\anything'), 'global matches everywhere')
check(scopeMatches('workspace:C:\\Repo', 'c:\\repo\\src'), 'a workspace matches a subdirectory, case-insensitively')
check(scopeMatches('workspace:C:\\Repo', 'C:\\repo2') === false, 'a sibling path with the same prefix does not match')
check(scopeMatches('workspace:C:\\Repo', undefined) === false, 'a workspace does not match without a cwd')
check(effectiveSkills({ tree: nearest, discovered, cwd: 'C:\\repo\\src', selection: undefined }).length === 2, 'a matching workspace publishes its skills')
check(effectiveSkills({ tree: nearest, discovered, cwd: 'C:\\other', selection: undefined }).length === 1, 'another workspace gets only the global ones')

// 5. custom selection narrows the eligible set but never widens it.
const off = tree({ 'g-aaaaaa': { id: 'g-aaaaaa', name: 'root', parentId: null, enabled: false, auto: null, scope: null } },
  { alpha: { name: 'alpha', groupId: 'g-aaaaaa', enabled: null, auto: null, scope: null } })
check(effectiveSkills({ tree: off, discovered, cwd: '/w', selection: { mode: 'custom', skills: ['alpha'] } }).length === 0, 'a custom pick cannot publish a disabled skill')
check(effectiveSkills({ tree: blank, discovered, cwd: '/w', selection: { mode: 'custom', skills: ['beta'] } }).length === 1, 'a custom pick narrows to the listed skill')
check(effectiveSkills({ tree: blank, discovered, cwd: '/w', selection: { mode: 'auto' } }).length === 3, 'auto mode ignores the stored list')

// 6. Legal parents exclude the node and its descendants.
const family = tree(
  { 'g-aaaaaa': { id: 'g-aaaaaa', name: 'root', parentId: null },
    'g-bbbbbb': { id: 'g-bbbbbb', name: 'child', parentId: 'g-aaaaaa' },
    'g-cccccc': { id: 'g-cccccc', name: 'other', parentId: null } },
  {},
)
check(legalParents(family, 'g-aaaaaa').every((group) => group.id === 'g-cccccc'), 'a group cannot move under itself or a descendant')

// 7. A cycle in the stored document is broken instead of hanging the page.
const cyclic = normalizeTree({
  version: 1,
  groups: {
    'g-aaaaaa': { id: 'g-aaaaaa', name: 'a', parentId: 'g-bbbbbb' },
    'g-bbbbbb': { id: 'g-bbbbbb', name: 'b', parentId: 'g-aaaaaa' },
  },
  skills: {},
})
check(Object.values(cyclic.groups).some((group) => group.parentId === null), 'a stored cycle is broken')

console.log(failures === 0 ? 'OK: tree inheritance, scope and selection behave as specified' : `FAILED: ${failures} check(s)`)
process.exit(failures === 0 ? 0 : 1)
