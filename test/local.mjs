/**
 * Local agent skill directories: discovery, standard-layout import, content
 * hashing, update detection, atomic replacement, and backups.
 *
 * Usage: node test/local.mjs
 */

import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const scratch = await mkdtemp(join(tmpdir(), 'dsh-skills-local-'))
process.env.DSH_HOME = scratch
const home = join(scratch, 'home')

const { scanExternal, resolveExternalSources, invalidateExternal } = await import('../bundle/lib/external.js')
const { importLocalSkill, checkUpdates, applyUpdates, readUpdates } = await import('../bundle/lib/updates.js')
const { installSkill, readRegistry, writeRegistry, collectSkillFolders } = await import('../bundle/lib/registry.js')
const { paths } = await import('../bundle/lib/state.js')
const { writeJson } = await import('../bundle/lib/state.js')
const { cleanupManagedTemps } = await import('../bundle/lib/library.js')

let failures = 0
function check(condition, message) {
  if (condition) return
  failures += 1
  console.error(`FAIL ${message}`)
}

const doc = (name, extra = '') => `---\nname: ${name}\ndescription: "用于测试的 ${name}。"\n---\n\n# ${name}\n\n${extra}Body.\n`

// 1. A plausible home: CC Switch central store, a flat Claude skill, Codex's
//    nested `.system` skills, a DSH user root, and one broken manifest.
await mkdir(join(home, '.cc-switch', 'skills', 'alpha', 'reference'), { recursive: true })
await writeFile(join(home, '.cc-switch', 'skills', 'alpha', 'SKILL.md'), doc('alpha', 'one\n'))
await writeFile(join(home, '.cc-switch', 'skills', 'alpha', 'reference', 'notes.md'), '# notes\n')
await mkdir(join(home, '.cc-switch', 'skills', 'broken'), { recursive: true })
await writeFile(join(home, '.cc-switch', 'skills', 'broken', 'SKILL.md'), 'no frontmatter\n')
await writeFile(join(home, '.cc-switch', 'settings.json'), JSON.stringify({ skillStorageLocation: 'cc_switch' }))
await mkdir(join(home, '.claude', 'skills'), { recursive: true })
await writeFile(join(home, '.claude', 'skills', 'beta.md'), doc('beta'))
await mkdir(join(home, '.codex', 'skills', '.system', 'gamma'), { recursive: true })
await writeFile(join(home, '.codex', 'skills', '.system', 'gamma', 'SKILL.md'), doc('gamma'))
await mkdir(join(home, '.dsh', 'skills', 'delta'), { recursive: true })
await writeFile(join(home, '.dsh', 'skills', 'delta', 'SKILL.md'), doc('delta'))
await mkdir(join(home, '.agents', 'skills', 'alpha'), { recursive: true })
await writeFile(join(home, '.agents', 'skills', 'alpha', 'SKILL.md'), doc('alpha', 'duplicate\n'))

const options = { home, dshHome: join(home, '.dsh'), agentsHome: join(home, '.agents'), ccSwitchStorage: 'cc_switch', force: true }
const scan = await scanExternal(options)
const sources = Object.fromEntries(scan.sources.map((source) => [source.id, source]))
check(sources['cc-switch']?.available === true && sources['cc-switch'].count === 1, 'the CC Switch store is scanned')
check(sources.codex?.count === 1, 'Codex `.system` skills are scanned one level down')
check(sources.claude?.count === 1, 'flat `<name>.md` skills are discovered')
check(scan.problems.length === 1, `one broken manifest is reported (${scan.problems.length})`)
const byName = new Map(scan.skills.map((skill) => [skill.name, skill]))
check(byName.has('alpha') && byName.has('beta') && byName.has('gamma') && byName.has('delta'), 'all valid skills are found')
check(byName.get('alpha')?.sourceId === 'cc-switch', 'the central CC Switch copy wins a duplicate')
check(byName.get('alpha')?.alsoIn.includes('Agents'), 'duplicates report their other locations')
check(byName.get('beta')?.flat === true, 'a flat skill is marked as flat')

// 2. With the shared directory configured as canonical, it wins instead.
const commonSources = await resolveExternalSources({ ...options, ccSwitchStorage: 'common' })
const commonScan = await scanExternal({ ...options, ccSwitchStorage: 'common', force: true })
const commonAlpha = commonScan.skills.find((skill) => skill.name === 'alpha')
check(commonAlpha?.sourceId === 'agents', 'skillStorageLocation=common prefers the shared directory')
check(commonSources[0].id === 'agents', 'the source list is ordered by priority')

// 3. Import copies the standard layout into the managed store.
const alpha = byName.get('alpha')
const alphaEntry = await importLocalSkill(alpha)
const alphaDir = join(paths().managedSkillsDir, 'alpha')
const copied = await readFile(join(alphaDir, 'reference', 'notes.md'), 'utf8')
const copiedManifest = await readFile(join(alphaDir, 'SKILL.md'), 'utf8')
check(copied === '# notes\n', 'supporting files are copied')
check(copiedManifest.includes('one'), 'SKILL.md is copied')
check(alphaEntry.origin?.kind === 'local' && alphaEntry.origin.agent === 'CC Switch', 'the origin agent is recorded')
let refused = false
try { await importLocalSkill(alpha) } catch { refused = true }
check(refused, 'importing a name twice is refused')

const betaEntry = await importLocalSkill(byName.get('beta'))
check((await readFile(join(paths().managedSkillsDir, 'beta', 'SKILL.md'), 'utf8')).includes('beta'), 'a flat skill becomes a standard folder')

// 4. Local update detection compares the origin with the installed copy.
let registry = await readRegistry()
registry.skills = { alpha: alphaEntry, beta: betaEntry }
await writeRegistry(registry)
let updates = await checkUpdates({ fetchRepository: () => [] })
check(updates.entries.alpha?.status === 'current', 'an untouched local origin is current')
await writeFile(join(home, '.cc-switch', 'skills', 'alpha', 'reference', 'notes.md'), '# notes changed\n')
updates = await checkUpdates({ fetchRepository: () => [] })
check(updates.entries.alpha?.status === 'update', 'a changed local origin is updatable')
const applied = await applyUpdates(['alpha'], { fetchRepository: () => [] })
check(applied.updated.length === 1, `the local update applies (${JSON.stringify(applied.failed)})`)
check((await readFile(join(alphaDir, 'reference', 'notes.md'), 'utf8')).includes('changed'), 'the managed copy is replaced')
const backups = await readdir(join(paths().backupsDir, 'alpha')).catch(() => [])
check(backups.length === 1, `a backup is kept before the replacement (${backups.length})`)
updates = await checkUpdates({ fetchRepository: () => [] })
check(updates.entries.alpha?.status === 'current', 'the refreshed copy matches its origin again')

// 5. Repository updates: the same hash path over a fetched archive.
const repoDoc = (body) => {
  const files = [
    { path: 'skills/repo-skill/SKILL.md', data: Buffer.from(`---\nname: repo-skill\ndescription: "来自仓库。"\n---\n\n${body}\n`) },
    { path: 'skills/repo-skill/extra.txt', data: Buffer.from(`${body}\n`) },
    // Spaces and CJK must install and hash the same on both sides.
    { path: 'skills/repo-skill/说明 中文.md', data: Buffer.from('中文参考\n') },
    // Case-only directory differences must not make the stored hash unreachable
    // on Windows/macOS, where both paths land in one directory.
    { path: 'skills/repo-skill/Ref/a.md', data: Buffer.from('a\n') },
    { path: 'skills/repo-skill/ref/b.md', data: Buffer.from('b\n') },
    // Files the disk walk ignores must also be ignored by the remote hash.
    { path: 'skills/repo-skill/Thumbs.db', data: Buffer.from('junk') },
    { path: 'skills/repo-skill/Thumbs.db/inner.md', data: Buffer.from('inside a skipped name') },
    { path: 'skills/repo-skill/scripts/venv/lib.py', data: Buffer.from('venv') },
    { path: 'skills/repo-skill/scripts/__pycache__/x.pyc', data: Buffer.from('cache') },
    { path: 'skills/repo-skill/Notes.md', data: Buffer.from('upper') },
    { path: 'skills/repo-skill/notes.md', data: Buffer.from('lower') },
  ]
  // Windows would turn `ads.txt:hidden` into an alternate data stream and show
  // only an empty `ads.txt` on disk; such paths must be skipped before install.
  if (process.platform === 'win32') files.push({ path: 'skills/repo-skill/ads.txt:hidden', data: Buffer.from('stream') })
  return files
}
const scanned = collectSkillFolders(repoDoc('v1'))
const repoEntry = await installSkill(scanned[0], 'owner/repo', { kind: 'repo', owner: 'owner', repo: 'repo', directory: scanned[0].directory })
check((await readFile(join(paths().managedSkillsDir, 'repo-skill', '说明 中文.md'), 'utf8')).includes('中文'), 'a file with spaces and CJK is installed')
const repoRootFiles = await readdir(join(paths().managedSkillsDir, 'repo-skill'))
check(!repoRootFiles.includes('Thumbs.db'), 'OS droppings are not installed')
check(!repoRootFiles.includes('ads.txt'), 'a Windows alternate-data-stream path is not installed')
const repoScripts = await readdir(join(paths().managedSkillsDir, 'repo-skill', 'scripts')).catch(() => [])
check(!repoScripts.includes('venv') && !repoScripts.includes('__pycache__'), 'tooling directories are not installed')
registry = await readRegistry()
registry.skills['repo-skill'] = repoEntry
await writeRegistry(registry)
const fakeFetch = (files) => async () => files
updates = await checkUpdates({ fetchRepository: fakeFetch(repoDoc('v1')) })
check(updates.entries['repo-skill']?.status === 'current', 'an unchanged repository is current')
updates = await checkUpdates({ fetchRepository: fakeFetch(repoDoc('v2')) })
check(updates.entries['repo-skill']?.status === 'update', 'a changed repository is updatable')
const repoApplied = await applyUpdates(['repo-skill'], { fetchRepository: fakeFetch(repoDoc('v2')) })
check(repoApplied.updated.length === 1, `the repository update applies (${JSON.stringify(repoApplied.failed)})`)
check((await readFile(join(paths().managedSkillsDir, 'repo-skill', 'extra.txt'), 'utf8')).includes('v2'), 'repository content is replaced')
const repoBackups = await readdir(join(paths().backupsDir, 'repo-skill')).catch(() => [])
check(repoBackups.length === 1, 'the repository update is backed up too')

// 6. A vanished origin is reported, not treated as an update.
await rm(join(home, '.cc-switch', 'skills', 'alpha'), { recursive: true, force: true })
updates = await checkUpdates({ fetchRepository: () => [] })
check(updates.entries.alpha?.status === 'missing', 'a deleted origin is reported as missing')

// 7. A linked origin (the CC Switch layout) is followed for check and apply.
const realSkill = join(home, 'real-linked')
await mkdir(realSkill, { recursive: true })
await writeFile(join(realSkill, 'SKILL.md'), doc('linked-skill', 'linked v1\n'))
const linkSkill = join(home, '.cc-switch', 'skills', 'linked-skill')
let linked = false
try {
  await symlink(realSkill, linkSkill, process.platform === 'win32' ? 'junction' : 'dir')
  linked = true
} catch {
  console.log('  note: symlinks are unavailable here; the linked-origin check is skipped')
}
if (linked) {
  const linkedEntry = await importLocalSkill({ name: 'linked-skill', path: linkSkill, flat: false, sourceId: 'cc-switch', label: 'CC Switch' })
  registry = await readRegistry()
  registry.skills['linked-skill'] = linkedEntry
  await writeRegistry(registry)
  updates = await checkUpdates({ fetchRepository: () => [] })
  check(updates.entries['linked-skill']?.status === 'current', 'a linked origin is followed and starts current')
  await writeFile(join(realSkill, 'SKILL.md'), doc('linked-skill', 'linked v2\n'))
  updates = await checkUpdates({ fetchRepository: () => [] })
  check(updates.entries['linked-skill']?.status === 'update', 'a change behind a link is detected')
  const linkedApplied = await applyUpdates(['linked-skill'], { fetchRepository: () => [] })
  check(linkedApplied.updated.length === 1, `a linked origin updates (${JSON.stringify(linkedApplied.failed)})`)
  check((await readFile(join(paths().managedSkillsDir, 'linked-skill', 'SKILL.md'), 'utf8')).includes('linked v2'), 'the linked content is copied')
}

// 8. An interrupted atomic write is recovered at startup instead of losing the
//    only copy of a skill.
await mkdir(join(paths().managedSkillsDir, '.old-recovered-123-abcd'), { recursive: true })
await writeFile(join(paths().managedSkillsDir, '.old-recovered-123-abcd', 'SKILL.md'), doc('recovered'))
await mkdir(join(paths().managedSkillsDir, '.tmp-ghost-456-abcd'), { recursive: true })
await writeFile(join(paths().managedSkillsDir, '.tmp-ghost-456-abcd', 'SKILL.md'), doc('ghost'))
await cleanupManagedTemps()
check((await readFile(join(paths().managedSkillsDir, 'recovered', 'SKILL.md'), 'utf8')).includes('recovered'), 'an interrupted replacement is restored')
check(!(await readdir(paths().managedSkillsDir)).some((name) => name.startsWith('.tmp-')), 'temporary folders are removed')

// 9. Concurrent document writes never share a temp path or leave invalid JSON.
const concurrent = join(paths().dataDir, 'concurrent.json')
await Promise.all(Array.from({ length: 60 }, (_, index) => writeJson(concurrent, { index })))
const concurrentDoc = JSON.parse(await readFile(concurrent, 'utf8'))
check(Number.isInteger(concurrentDoc.index), 'concurrent writes leave valid JSON')

invalidateExternal()
await rm(scratch, { recursive: true, force: true })
console.log(failures === 0 ? 'OK: local discovery, import, hashing, updates, and backups work' : `FAILED: ${failures} check(s)`)
process.exit(failures === 0 ? 0 : 1)
