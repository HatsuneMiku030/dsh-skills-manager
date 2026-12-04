/**
 * Model check for the composer picker rows.
 *
 * The real row builder is extracted from client.js and run against a fixture, so
 * this catches the two failures we shipped: a filter that dropped ancestor groups
 * (empty menu) and dead rows for groups with no selectable skills (飞书).
 *
 * Usage: node test/picker.mjs
 */

import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

let failures = 0
function check(condition, message) {
  if (condition) return
  failures += 1
  console.error('FAIL ' + message)
}

const source = await readFile(new URL('../bundle/client.js', import.meta.url), 'utf8')
const take = (startMarker, endMarker) => {
  const start = source.indexOf(startMarker)
  const end = source.indexOf(endMarker, start)
  if (start < 0 || end < 0) throw new Error(`cannot extract ${startMarker}`)
  return source.slice(start, end)
}
const snippets = [
  take('const pickerSelected = () =>', 'function pickerPick('),
  take('function pickerManagedSkills() {', '/** 扁平的可操作行'),
  take('function pickerRows() {', 'function pickerActivate('),
  take('function pickerActivate(row) {', '/** Expand or collapse one group row'),
]

/** Build rows for one state, mirroring how the picker initialises. */
function rowsOf(state, collapsed = []) {
  const context = {
    picker: { state, query: '', collapsed: new Set(collapsed), highlight: 0 },
    t: (key) => key,
    console,
  }
  vm.createContext(context)
  vm.runInContext(snippets.join('\n'), context)
  vm.runInContext('globalThis.rows = pickerRows()', context)
  return context.rows
}

const fixture = {
  groups: [
    { id: 'dotnet', name: 'dotnet', parentId: null, enabled: true },
    { id: 'base', name: '基础', parentId: 'dotnet', enabled: true },
    { id: 'feishu', name: '飞书', parentId: null, enabled: true },
    { id: 'local', name: '本地导入', parentId: null, enabled: true },
  ],
  skills: [
    { name: 'cs-one', groupId: 'base', control: 'tree', enabled: true },
    { name: 'cs-two', groupId: 'base', control: 'tree', enabled: true },
    { name: 'lark-one', groupId: 'feishu', control: 'file', enabled: true },
    { name: 'lark-two', groupId: 'feishu', control: 'file', enabled: true },
  ],
}

const rows = rowsOf(fixture, ['base'])
const labels = rows.map((row) => `${row.kind}:${row.label}`)
check(labels.includes('group:dotnet'), 'dotnet root row is rendered')
check(labels.includes('group:基础'), 'an expanded root renders its child groups')
check(labels.includes('group:飞书'), 'a workspace-skills group is now selectable in the picker')
check(!rows.some((row) => row.label === '本地导入'), 'an empty group is hidden')
check(!rows.some((row) => row.label === 'cs-one'), 'collapsed child groups hide their skills')

const expanded = rowsOf(fixture, [])
check(expanded.some((row) => row.kind === 'skill' && row.label === 'cs-one'), 'expanded groups render their skills')
check(expanded.some((row) => row.kind === 'skill' && row.label === 'lark-one'), 'file-controlled skills are selectable per chat now')

// Opening the picker starts from "every group folded": only roots are visible.
const allGroupIds = fixture.groups.map((group) => group.id)
const folded = rowsOf(fixture, allGroupIds)
check(folded.every((row) => row.kind === 'group' && row.depth === 0), 'not a single skill or child group is shown while folded')
check(folded.some((row) => row.label === 'dotnet'), 'the top-level groups stay visible when folded')
check(!folded.some((row) => row.label === '基础'), 'a child group hides while its parent is folded')
check(!folded.some((row) => row.kind === 'skill'), 'folded groups hide every skill')

// Group activation must select the subtree; nothing selectable means no request.
const activated = []
const context = {
  picker: { state: fixture, query: '', collapsed: new Set(), highlight: 0 },
  t: (key) => key,
  console,
  pickerPick: (names, next) => activated.push({ names, next }),
  emit: () => {},
}
vm.createContext(context)
vm.runInContext(snippets.join('\n'), context)
context.pickerPick = context.pickerPick ?? ((names, next) => activated.push({ names, next }))
const groupRow = { kind: 'group', id: 'base', checked: false, disabled: false }
vm.runInContext('globalThis.pick = pickerActivate', context)
context.pick(groupRow)
check(activated.length === 1 && activated[0].names.length === 2 && activated[0].next === true, 'activating a group picks its whole subtree')

if (failures > 0) {
  console.error(failures + ' check(s) failed')
  process.exit(1)
}
console.log('OK: picker hides unselectable groups, expands on row click and selects subtrees')
