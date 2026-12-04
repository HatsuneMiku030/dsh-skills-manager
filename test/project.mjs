/**
 * Model checks for project-level skills: discovery from a workspace's
 * `.agents/skills` / `.dsh/skills`, adoption into the workspace group, and the
 * file switch (rename SKILL.md) that hides a skill from DSH's own discovery.
 *
 * Usage: node test/project.mjs
 */

import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = await mkdtemp(join(tmpdir(), 'smk-home-'))
const project = await mkdtemp(join(tmpdir(), 'smk-project-'))
const other = await mkdtemp(join(tmpdir(), 'smk-other-'))
process.env.DSH_HOME = home

const { discoverSkills, setSkillFileEnabled } = await import('../bundle/lib/skills.js')
const { loadManaged } = await import('../bundle/lib/reconcile.js')
const { ManagedSkillsProvider } = await import('../bundle/lib/provider.js')
const { WorkspaceSkillsProvider } = await import('../bundle/lib/preset-provider.js')
const { writeSessions } = await import('../bundle/lib/tree.js')

let failures = 0
function check(condition, message) {
  if (condition) return
  failures += 1
  console.error(`FAIL ${message}`)
}

async function writeSkill(root, directory, name, description) {
  const folder = join(root, directory, name)
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\n\nBody of ${name}.\n`, 'utf8')
}

await writeSkill(project, '.agents/skills', 'lark-demo', 'Workspace skill from .agents')
await writeSkill(project, '.dsh/skills', 'local-demo', 'Workspace skill from .dsh')
await writeSkill(other, '.agents/skills', 'other-demo', 'Other workspace skill')

const discovered = await discoverSkills([project])
const byName = new Map(discovered.skills.map((skill) => [skill.name, skill]))
check(byName.has('lark-demo'), 'discovers .agents/skills')
check(byName.has('local-demo'), 'discovers .dsh/skills')
check(byName.get('lark-demo')?.source === 'project-agents', 'labels the agents source')
check(byName.get('lark-demo')?.fileSwitch === true, 'marks the skill as file-switched')
check(byName.get('lark-demo')?.fileDisabled === false, 'starts enabled')

// Adoption creates the workspace group and keeps entries through other reads.
const first = await loadManaged([project])
const group = Object.values(first.tree.groups).find((entry) => entry.name === '工作区技能')
check(group !== undefined, 'creates the workspace group')
check(typeof group?.note === 'string' && group.note.includes('SKILL.md.disabled'), 'the note explains the file switch')
check(first.tree.skills['lark-demo']?.groupId === group?.id, 'adopts the workspace skill into that group')
const second = await loadManaged([other])
check(second.tree.skills['lark-demo'] !== undefined, 'keeps entries from unscanned workspaces')

// The provider never publishes project skills: DSH's preset-level provider does.
const provider = new ManagedSkillsProvider({ get() {} }, {}, { providerName: 'skills-manager' })
const candidates = await provider.list({ scope: { id: 'session-test' }, cwd: project })
check(!candidates.some((candidate) => candidate.name === 'lark-demo'), 'does not duplicate a project skill')

// Disable by file, then the name is gone from discovery; re-enable restores it.
const folder = join(project, '.agents/skills/lark-demo')
await setSkillFileEnabled(folder, false)
await expectMissing(join(folder, 'SKILL.md'))
const disabledContent = await readFile(join(folder, 'SKILL.md.disabled'), 'utf8')
check(disabledContent.includes('Body of lark-demo'), 'keeps the body in the disabled file')
const afterDisable = await discoverSkills([project])
const disabledSkill = afterDisable.skills.find((skill) => skill.name === 'lark-demo')
check(disabledSkill?.fileDisabled === true, 'discovers the disabled file for the manager')

// The preset-scoped provider is what makes workspace skills selectable per chat:
// visible by default, hidden once a custom selection leaves them out.
await setSkillFileEnabled(folder, true)
const workspaceProvider = new WorkspaceSkillsProvider({ get() {} }, {}, { providerName: 'skills-manager-workspace' })
const autoList = await workspaceProvider.list({ scope: { id: 'session-auto' }, cwd: project })
const visibleWorkspace = autoList.find((candidate) => candidate.name === 'lark-demo')
check(visibleWorkspace?.invocation.modelInvocable === true, 'workspace skill is visible by default')
check(visibleWorkspace?.rank === 50, 'workspace candidate outranks the shipped project provider')
check((await workspaceProvider.get(visibleWorkspace, { cwd: project }))?.content.includes('Body of lark-demo'), 'loads the workspace body')

await writeSessions({ 'session-custom': { mode: 'custom', skills: [] } })
const hiddenList = await workspaceProvider.list({ scope: { id: 'session-custom' }, cwd: project })
const hiddenWorkspace = hiddenList.find((candidate) => candidate.name === 'lark-demo')
check(hiddenWorkspace !== undefined, 'a deselected workspace skill still publishes a shadow')
check(hiddenWorkspace?.invocation.modelInvocable === false, 'the shadow hides it from that conversation')
check((await workspaceProvider.get(hiddenWorkspace, { scope: { id: 'session-custom' }, cwd: project })) === undefined, 'a hidden workspace skill loads nothing')

await writeSessions({ 'session-picked': { mode: 'custom', skills: ['lark-demo'] } })
const pickedList = await workspaceProvider.list({ scope: { id: 'session-picked' }, cwd: project })
check(pickedList.find((candidate) => candidate.name === 'lark-demo')?.invocation.modelInvocable === true, 'a picked workspace skill is visible again')

// The file switch still wins over every selection.
await writeSessions({})
await setSkillFileEnabled(folder, false)
const disabledList = await workspaceProvider.list({ scope: { id: 'session-auto' }, cwd: project })
check(disabledList.find((candidate) => candidate.name === 'lark-demo')?.invocation.modelInvocable === false, 'a file-disabled workspace skill stays hidden')
await setSkillFileEnabled(folder, true)
const restored = (await discoverSkills([project])).skills.find((skill) => skill.name === 'lark-demo')
check(restored?.fileDisabled === false, 'restores the skill by renaming back')

async function expectMissing(path) {
  let missing = false
  try {
    await readFile(path, 'utf8')
  } catch {
    missing = true
  }
  check(missing, `${path} is gone`)
}

await rm(home, { recursive: true, force: true })
await rm(project, { recursive: true, force: true })
await rm(other, { recursive: true, force: true })

if (failures > 0) {
  console.error(`${failures} check(s) failed`)
  process.exit(1)
}
console.log('OK: workspace skills are discovered, adopted, and switched by renaming their file')
