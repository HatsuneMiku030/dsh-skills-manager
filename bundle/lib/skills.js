/**
 * Discovery of the skills this manager is responsible for.
 *
 * Three kinds of roots are scanned:
 * - `<dsh home>/skills-manager/skills` — skills imported into the manager;
 * - `<dsh home>/dotnet-skills/skills` — what the .NET installer writes;
 * - `<projectRoot>/.dsh/skills` and `<projectRoot>/.agents/skills` — the project
 *   roots DSH's own filesystem provider scans. These are published at a lower
 *   rank so the manager can switch them off (see `roots.js`).
 *
 * None of them is a directory the shipped filesystem provider reads except the
 * project ones, and those are shadowed on purpose.
 *
 * @module dsh-skills-manager/skills
 */

import { createRequire } from 'node:module'
import { readFile, readdir, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { paths } from './state.js'
import { projectRootsFor } from './roots.js'

const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Roots the manager owns itself; they never depend on a workspace. */
export function managedSources() {
  const roots = paths()
  return [
    { source: 'managed', dir: roots.managedSkillsDir, group: '本地导入' },
    { source: 'dotnet', dir: roots.dotnetSkillsDir, group: 'dotnet' },
  ]
}

/**
 * Every root to scan, project roots first so their candidates win a duplicate.
 * @param cwds - working directories whose project roots should be included.
 */
export async function sources(cwds = []) {
  const project = await projectRootsFor(cwds)
  return [...project, ...managedSources()]
}

let yamlModule
let yamlLoaded = false

let scopeModule
let scopeLoaded = false

/** Resolve the DSH scope library from the running installation. */
export function loadScopeLibrary() {
  if (scopeLoaded) return scopeModule
  scopeLoaded = true
  const anchors = [new URL('../index.js', import.meta.url)]
  if (typeof process.env.DSH_INSTALL_DIR === 'string' && process.env.DSH_INSTALL_DIR !== '') {
    anchors.push(pathToFileURL(join(process.env.DSH_INSTALL_DIR, 'index.js')))
  }
  if (typeof process.resourcesPath === 'string' && process.resourcesPath !== '') {
    anchors.push(pathToFileURL(join(process.resourcesPath, 'app.asar', 'dsh', 'node_modules', 'index.js')))
  }
  for (const anchor of anchors) {
    try {
      const loaded = createRequire(anchor)('@deepseek-ai/dsh-scope')
      if (loaded !== null && typeof loaded.createScope === 'function') {
        scopeModule = loaded
        return scopeModule
      }
    } catch {
      // Try the next anchor; without the library the file switch still works.
    }
  }
  return undefined
}

function loadYaml() {
  if (yamlLoaded) return yamlModule
  yamlLoaded = true
  const anchors = [new URL('../index.js', import.meta.url)]
  if (typeof process.env.DSH_INSTALL_DIR === 'string' && process.env.DSH_INSTALL_DIR !== '') {
    anchors.push(pathToFileURL(join(process.env.DSH_INSTALL_DIR, 'index.js')))
  }
  // Desktop runs the Host from inside app.asar, where the installation
  // directory variable may be absent; the packaged node_modules anchor covers it.
  if (typeof process.resourcesPath === 'string' && process.resourcesPath !== '') {
    anchors.push(pathToFileURL(join(process.resourcesPath, 'app.asar', 'dsh', 'node_modules', 'index.js')))
  }
  for (const anchor of anchors) {
    try {
      const loaded = createRequire(anchor)('yaml')
      if (loaded !== null && typeof loaded.parse === 'function') {
        yamlModule = loaded
        return yamlModule
      }
    } catch {
      // Try the next anchor; a missing parser means the skill is skipped.
    }
  }
  return undefined
}

/**
 * Parse one `SKILL.md`.
 * @param raw - document text.
 * @returns The fields this manager publishes, or an error string.
 */
export function parseDocument(raw) {
  if (typeof raw !== 'string' || !raw.startsWith('---')) return { error: 'missing frontmatter' }
  const lines = raw.split('\n')
  let end = 1
  while (end < lines.length && lines[end].replace(/\r$/, '') !== '---') end += 1
  if (end >= lines.length) return { error: 'unterminated frontmatter' }
  const yaml = loadYaml()
  if (yaml === undefined) return { error: 'the yaml package could not be resolved' }
  let data
  try {
    data = yaml.parse(lines.slice(1, end).join('\n'))
  } catch (error) {
    return { error: `invalid frontmatter: ${error instanceof Error ? error.message : String(error)}` }
  }
  const name = typeof data?.name === 'string' ? data.name.trim() : ''
  const description = typeof data?.description === 'string' ? data.description.replaceAll(/\s+/g, ' ').trim() : ''
  if (!SKILL_NAME.test(name)) return { error: `invalid skill name "${name}"` }
  if (description === '') return { error: 'missing description' }
  return {
    name,
    description,
    invocable: data['disable-model-invocation'] !== true && data['user-invocable'] !== false,
    body: lines.slice(end + 1).join('\n').trim(),
  }
}

/**
 * Scan every managed and project root.
 * @param cwds - working directories whose project roots should be included.
 * @returns Discovered skills, plus the problems that kept others out.
 */
export async function discoverSkills(cwds = []) {
  const found = []
  const problems = []
  for (const root of await sources(cwds)) {
    let entries
    try {
      entries = await readdir(root.dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      // Hidden folders are tooling, never a skill: this also keeps an in-flight
      // `.tmp-*` / `.old-*` atomic write out of the catalog.
      if (entry.name.startsWith('.')) continue
      const directory = join(root.dir, entry.name)
      let raw
      let fileDisabled = false
      try {
        raw = await readFile(join(directory, 'SKILL.md'), 'utf8')
      } catch {
        // Project skills are switched off by renaming the instruction file, so a
        // disabled one is still discovered here and stays manageable.
        if (root.fileSwitch !== true) continue
        try {
          raw = await readFile(join(directory, 'SKILL.md.disabled'), 'utf8')
          fileDisabled = true
        } catch {
          continue
        }
      }
      const parsed = parseDocument(raw)
      if ('error' in parsed) {
        problems.push({ path: join(directory, 'SKILL.md'), message: parsed.error })
        continue
      }
      found.push({
        name: parsed.name,
        description: parsed.description,
        invocable: parsed.invocable,
        source: root.source,
        fileSwitch: root.fileSwitch === true,
        fileDisabled,
        directory,
        root: root.root,
        scopeDefault: root.scope ?? null,
        rank: root.rank,
      })
    }
  }
  found.sort((left, right) => left.name.localeCompare(right.name))
  return { skills: dedupe(found), problems }
}

/** One entry per name; the first source wins a duplicate. */
function dedupe(skills) {
  const seen = new Map()
  for (const skill of skills) if (!seen.has(skill.name)) seen.set(skill.name, skill)
  return [...seen.values()]
}

/**
 * Toggle one project skill by renaming its instruction file.
 * @param directory - the skill directory.
 * @param enabled - true restores `SKILL.md`, false renames it aside.
 * @returns the file name now on disk.
 */
export async function setSkillFileEnabled(directory, enabled) {
  const active = join(directory, 'SKILL.md')
  const disabled = join(directory, 'SKILL.md.disabled')
  if (enabled) {
    try {
      await readFile(active, 'utf8')
      return 'SKILL.md'
    } catch {
      await rename(disabled, active)
      return 'SKILL.md'
    }
  }
  try {
    await readFile(disabled, 'utf8')
    return 'SKILL.md.disabled'
  } catch {
    await rename(active, disabled)
    return 'SKILL.md.disabled'
  }
}

/** Read one skill body from its directory. */
export async function readSkillBody(directory) {
  return await readFile(join(directory, 'SKILL.md'), 'utf8')
}
