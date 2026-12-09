/**
 * Third-party skill intake: reference parsing, repository scanning rules, and
 * the guards that keep an archive from writing outside the managed store.
 *
 * Usage: node test/registry.mjs
 * Live repository access (optional): DSH_REGISTRY_LIVE=1 node test/registry.mjs
 */

import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const scratch = await mkdtemp(join(tmpdir(), 'dsh-skills-registry-'))
process.env.DSH_HOME = scratch

const { collectSkillFolders, installSkill, parseReference, scanRepository } = await import('../bundle/lib/registry.js')
const { paths } = await import('../bundle/lib/state.js')

let failures = 0
function check(condition, message) {
  if (condition) return
  failures += 1
  console.error(`FAIL ${message}`)
}

// 1. Reference parsing: the page accepts a skill link, a repo link, or shorthand.
const valid = parseReference('https://www.skills.sh/vercel-labs/skills/find-skills')
check(valid.owner === 'vercel-labs' && valid.repo === 'skills' && valid.slug === 'find-skills', 'a skills.sh skill link parses')
const repoOnly = parseReference('anthropics/skills')
check(repoOnly.owner === 'anthropics' && repoOnly.repo === 'skills' && repoOnly.slug === undefined, 'owner/repo parses without a slug')
check(parseReference('https://github.com/vercel-labs/skills').repo === 'skills', 'a GitHub repo link parses')
check(parseReference('https://example.com/a/b').error !== undefined, 'a foreign host is refused')
check(parseReference('https://www.skills.sh/packs/abc').error !== undefined, 'a navigation page is refused')
check(parseReference('https://www.skills.sh/site/uizze.sh/x').error !== undefined, 'a well-known source is refused with a message')
check(parseReference('').error !== undefined, 'empty input is refused')

// 2. Scanning rules: only directories holding SKILL.md, no dot-directories.
const doc = (name) => `---\nname: ${name}\ndescription: "用于测试的 ${name}。"\n---\n\n# ${name}\n\nBody.\n`
const files = [
  { path: 'repo-abc123/skills/alpha/SKILL.md', data: Buffer.from(doc('alpha')) },
  { path: 'repo-abc123/skills/alpha/reference/notes.md', data: Buffer.from('# notes\n') },
  { path: 'repo-abc123/skills/beta/SKILL.md', data: Buffer.from(doc('beta')) },
  { path: 'repo-abc123/.automations/triage/skills/triage/SKILL.md', data: Buffer.from(doc('triage')) },
  { path: 'repo-abc123/README.md', data: Buffer.from('# repo\n') },
  { path: 'repo-abc123/skills/alpha/node_modules/x/SKILL.md', data: Buffer.from(doc('nested-module')) },
  { path: 'repo-abc123/skills/alpha/../../escape/SKILL.md', data: Buffer.from(doc('escape')) },
]
const { repositoryPath } = await import('../bundle/lib/archive.js')
const scanned = collectSkillFolders(files.map((file) => ({ path: repositoryPath(file.path), data: file.data })))
const slugs = scanned.map((skill) => skill.slug).sort()
check(slugs.includes('alpha') && slugs.includes('beta'), 'skill folders are found by their SKILL.md')
check(!slugs.includes('triage'), 'dot-directories are skipped')
check(!slugs.includes('x') && !slugs.includes('escape'), 'node_modules and parent-escape paths are skipped')
const alpha = scanned.find((skill) => skill.slug === 'alpha')
check(alpha !== undefined && alpha.files === 2, `supporting files stay with their skill (${alpha?.files})`)
check(alpha !== undefined && alpha.description.startsWith('用于测试的 alpha'), 'the frontmatter description is read')

// 3. Installing writes only inside the managed store.
const entry = await installSkill(alpha, 'owner/repo')
const onDisk = (await readdir(join(paths().managedSkillsDir, 'alpha'), { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile())
  .map((entry) => entry.name)
check(onDisk.length === 2 && onDisk.includes('notes.md'), `both files are written (${onDisk.join(', ')})`)
const manifest = await readFile(join(paths().managedSkillsDir, 'alpha', 'SKILL.md'), 'utf8')
check(manifest.includes('用于测试的 alpha'), 'SKILL.md keeps its content')
let replaced = false
try { await installSkill(alpha, 'owner/repo') } catch { replaced = true }
check(replaced, 'a plain install never replaces an existing folder')
check((await readFile(join(paths().managedSkillsDir, 'alpha', 'SKILL.md'), 'utf8')) === manifest, 'the existing folder is untouched')
check(entry.source === 'owner/repo' && entry.hash.length === 64, 'the registry entry records source and hash')
check(entry.origin?.kind === 'repo' && entry.origin.owner === 'owner' && entry.origin.repo === 'repo', 'the registry entry records the repository origin')

// 4. Guards: an oversized file and a hostile relative path are refused.
const huge = { ...alpha, entries: [{ path: 'skills/alpha/huge.bin', data: Buffer.alloc(600 * 1024) }] }
let refusedHuge = false
try { await installSkill(huge, 'owner/repo') } catch { refusedHuge = true }
check(refusedHuge, 'a file above the size limit is refused')
const hostile = { ...alpha, entries: [{ path: 'skills/alpha/../../../etc/passwd', data: Buffer.from('x') }] }
let refusedHostile = false
try { await installSkill(hostile, 'owner/repo') } catch { refusedHostile = true }
check(refusedHostile, 'a path escaping the skill directory is refused')

// 5. Optional: one live repository scan, the same path the page takes.
if (process.env.DSH_REGISTRY_LIVE === '1') {
  const live = await scanRepository({ owner: 'vercel-labs', repo: 'skills', slug: 'find-skills' })
  check(live.skills.length === 1 && live.skills[0].slug === 'find-skills', 'a live skills.sh repository scans')
  console.log(`live scan: ${live.source} -> ${live.skills.map((skill) => skill.slug).join(', ')}`)
}

await rm(scratch, { recursive: true, force: true })
console.log(failures === 0 ? 'OK: third-party skill intake parses, scans, installs, and refuses hostile input' : `FAILED: ${failures} check(s)`)
process.exit(failures === 0 ? 0 : 1)
