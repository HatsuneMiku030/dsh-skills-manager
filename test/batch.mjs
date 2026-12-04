/**
 * Model checks for the batch move: several groups/skills into one target,
 * root moves, subtree rejection, and unknown targets.
 *
 * Usage: node test/batch.mjs
 */

import { moveNodes, normalizeTree, nextOrder } from '../bundle/lib/tree.js'

let failures = 0
function check(condition, message) {
  if (condition) return
  failures += 1
  console.error('FAIL ' + message)
}

function tree() {
  return normalizeTree({
    version: 1,
    groups: {
      'g-aaaaaa1': { name: 'alpha', parentId: null, order: 0 },
      'g-aaaaaa2': { name: 'beta', parentId: null, order: 1 },
      'g-aaaaaa3': { name: 'gamma', parentId: null, order: 2 },
      'g-aaaaaa4': { name: 'child', parentId: 'g-aaaaaa1', order: 0 },
    },
    skills: {
      one: { groupId: 'g-aaaaaa2' },
      two: { groupId: 'g-aaaaaa2' },
      three: { groupId: 'g-aaaaaa3' },
    },
  })
}

// Skills and groups move together into one target.
const first = tree()
const result = moveNodes(first, { groupIds: ['g-aaaaaa3'], skillNames: ['one', 'two'], targetId: 'g-aaaaaa1' })
check(result.moved === 3, 'moves three items')
check(first.skills.one.groupId === 'g-aaaaaa1', 'skill one moved')
check(first.skills.two.groupId === 'g-aaaaaa1', 'skill two moved')
check(first.groups['g-aaaaaa3'].parentId === 'g-aaaaaa1', 'group moved')
check(first.groups['g-aaaaaa3'].order === nextOrder(first, 'g-aaaaaa1') - 1, 'group appended last')

// Groups can move to the top level; skills reach the moved group too.
const second = tree()
moveNodes(second, { groupIds: ['g-aaaaaa4'], skillNames: [], targetId: null })
check(second.groups['g-aaaaaa4'].parentId === null, 'group moves to the root')

// A group cannot enter itself or a descendant.
const third = tree()
check(moveNodes(third, { groupIds: ['g-aaaaaa1'], targetId: 'g-aaaaaa1' }).error !== undefined, 'rejects itself')
check(moveNodes(third, { groupIds: ['g-aaaaaa1'], targetId: 'g-aaaaaa4' }).error !== undefined, 'rejects a descendant')

// Unknown items and empty selection are refused without mutating.
const fourth = tree()
check(moveNodes(fourth, { groupIds: [], skillNames: [], targetId: null }).error !== undefined, 'rejects empty selection')
check(moveNodes(fourth, { groupIds: [], skillNames: ['nope'], targetId: 'g-aaaaaa1' }).error !== undefined, 'rejects unknown skill')
check(moveNodes(fourth, { groupIds: ['g-aaaaaa3'], targetId: 'g-missing' }).error !== undefined, 'rejects unknown target')
check(fourth.skills.one.groupId === 'g-aaaaaa2', 'failed moves leave the tree alone')

if (failures > 0) {
  console.error(failures + ' check(s) failed')
  process.exit(1)
}
console.log('OK: batch moves group and skills together and refuse illegal targets')
