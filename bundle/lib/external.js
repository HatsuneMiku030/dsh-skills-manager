/**
 * Skills that already live in another agent's directory.
 *
 * A fresh installation starts with an empty managed store, while the user has
 * usually collected skills somewhere else already: CC Switch keeps its central
 * copy in `~/.cc-switch/skills` (or `~/.agents/skills` when configured that
 * way), and Claude Code, Codex, Gemini CLI and friends each have their own
 * directory. This module discovers those roots read-only so the page can offer a
 * standard-layout copy into the manager's own store.
 *
 * @module dsh-skills-manager/external
 */

import { readFile, readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseDocument } from './skills.js'
import { paths } from './state.js'

/** How long one scan of every known root is reused. */
const TTL = 8 * 1000

/** A skill manifest beyond this size is not a realistic instruction file. */
const MANIFEST_LIMIT = 1024 * 1024

let cached = null

/**
 * The known agent directories, in dedupe priority order.
 *
 * CC Switch's own setting decides whether its central copy or the shared
 * `~/.agents/skills` directory is canonical: when the user stores skills in the
 * common directory, the CC Switch folder is usually a leftover.
 *
 * @param options - optional overrides for tests: `home`, `env`, `dshHome`, `agentsHome`, `ccSwitchStorage`.
 * @returns Source descriptors `{ id, label, dir, priority, nested?, skip? }`.
 */
export async function resolveExternalSources(options = {}) {
  const env = options.env ?? process.env
  const home = options.home ?? homedir()
  const dshHome = options.dshHome ?? (nonEmpty(env.DSH_HOME) ?? paths().home)
  const agentsHome = options.agentsHome ?? (nonEmpty(env.DSH_AGENTS_HOME) ?? join(home, '.agents'))
  const storage = options.ccSwitchStorage ?? (await readCcSwitchStorage(join(home, '.cc-switch')))
  const common = typeof storage === 'string' && storage.toLowerCase() === 'common'

  const xdg = nonEmpty(env.XDG_CONFIG_HOME) ?? join(home, '.config')
  const claudeHome = nonEmpty(env.CLAUDE_CONFIG_DIR) ?? join(home, '.claude')
  const codexHome = nonEmpty(env.CODEX_HOME) ?? join(home, '.codex')
  const geminiHome = nonEmpty(env.GEMINI_CLI_HOME) ?? join(home, '.gemini')
  const opencodeHome = join(xdg, 'opencode')
  const piHome = nonEmpty(env.PI_CODING_AGENT_DIR) ?? join(home, '.pi', 'agent')
  const minimaxHome = nonEmpty(env.MINIMAX_DATA_DIR) ?? join(home, '.minimax')

  const sources = [
    { id: 'agents', label: 'Agents', dir: join(agentsHome, 'skills'), priority: common ? 10 : 20 },
    { id: 'cc-switch', label: 'CC Switch', dir: join(home, '.cc-switch', 'skills'), priority: common ? 30 : 10 },
    { id: 'dsh', label: 'DSH', dir: join(dshHome, 'skills'), priority: 40 },
    { id: 'claude', label: 'Claude Code', dir: join(claudeHome, 'skills'), priority: 50 },
    { id: 'codex', label: 'Codex', dir: join(codexHome, 'skills'), priority: 60, nested: ['.system'] },
    { id: 'gemini', label: 'Gemini CLI', dir: join(geminiHome, 'skills'), priority: 70 },
    { id: 'grok', label: 'Grok Build', dir: join(home, '.grok', 'skills'), priority: 80 },
    { id: 'opencode', label: 'OpenCode', dir: join(opencodeHome, 'skills'), priority: 90 },
    { id: 'hermes', label: 'Hermes', dir: join(home, '.hermes', 'skills'), priority: 100 },
    { id: 'pi', label: 'Pi', dir: join(piHome, 'skills'), priority: 110 },
    { id: 'minimax', label: 'MiniMax Code', dir: join(minimaxHome, 'skills'), priority: 120 },
    { id: 'copilot', label: 'Copilot', dir: join(home, '.copilot', 'skills'), priority: 130 },
    { id: 'codebuddy', label: 'CodeBuddy', dir: join(home, '.codebuddy', 'skills'), priority: 140 },
    { id: 'workbuddy', label: 'WorkBuddy', dir: join(home, '.workbuddy', 'skills'), priority: 150 },
    { id: 'cursor', label: 'Cursor', dir: join(home, '.cursor', 'skills'), priority: 160 },
  ]
  return sources.sort((left, right) => left.priority - right.priority)
}

async function readCcSwitchStorage(base) {
  try {
    const document = JSON.parse(await readFile(join(base, 'settings.json'), 'utf8'))
    return typeof document?.skillStorageLocation === 'string' ? document.skillStorageLocation : undefined
  } catch {
    return undefined
  }
}

/**
 * Scan every known root read-only.
 * @param options - `force` bypasses the cache; the rest are test overrides.
 * @returns `{ sources, skills, problems, scannedAt }`.
 */
export async function scanExternal(options = {}) {
  const key = cacheKey(options)
  if (options.force !== true && cached !== null && cached.key === key && Date.now() - cached.at < TTL) {
    return cached.value
  }
  const sources = await resolveExternalSources(options)
  const skills = []
  const problems = []
  const summaries = []
  for (const source of sources) {
    const found = await scanSource(source, problems)
    summaries.push({ id: source.id, label: source.label, dir: source.dir, available: found.available, count: found.entries.length })
    skills.push(...found.entries)
  }
  const deduped = dedupe(skills)
  const value = { sources: summaries, skills: deduped, problems, scannedAt: new Date().toISOString() }
  cached = { key, at: Date.now(), value }
  return value
}

/** Drop the cached scan, e.g. after an import changed what is available. */
export function invalidateExternal() {
  cached = null
}

async function scanSource(source, problems) {
  let entries
  try {
    const info = await stat(source.dir)
    if (!info.isDirectory()) return { available: false, entries: [] }
    entries = await readdir(source.dir, { withFileTypes: true })
  } catch {
    return { available: false, entries: [] }
  }
  const found = []
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (entry.name.startsWith('.')) {
      // Codex keeps its built-in skills one level down in `.system`; everything
      // else hidden is tooling, not a skill.
      if (source.nested?.includes(entry.name) === true && (await isDirectory(join(source.dir, entry.name)))) {
        found.push(...await scanSkillChildren(join(source.dir, entry.name), source, problems))
      }
      continue
    }
    const skill = await readSkillEntry(join(source.dir, entry.name), entry.name, source, problems)
    if (skill !== undefined) found.push(skill)
  }
  return { available: true, entries: found }
}

async function scanSkillChildren(directory, source, problems) {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch {
    return []
  }
  const found = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const skill = await readSkillEntry(join(directory, entry.name), entry.name, source, problems)
    if (skill !== undefined) found.push(skill)
  }
  return found
}

async function readSkillEntry(full, slug, source, problems) {
  if (await isDirectory(full)) {
    const manifest = join(full, 'SKILL.md')
    let raw
    try {
      const info = await stat(manifest)
      if (info.size > MANIFEST_LIMIT) {
        problems.push({ path: manifest, message: 'SKILL.md is larger than 1 MB', source: source.id })
        return undefined
      }
      raw = await readFile(manifest, 'utf8')
    } catch {
      return undefined
    }
    const parsed = parseDocument(raw)
    if ('error' in parsed) {
      problems.push({ path: manifest, message: parsed.error, source: source.id })
      return undefined
    }
    return {
      sourceId: source.id,
      label: source.label,
      priority: source.priority,
      slug,
      name: parsed.name,
      description: parsed.description,
      invocable: parsed.invocable,
      path: full,
      flat: false,
    }
  }
  if (!slug.toLowerCase().endsWith('.md')) return undefined
  const flatSlug = slug.replace(/\.md$/i, '')
  if (flatSlug === '' || slug.toLowerCase() === 'readme.md') return undefined
  let raw
  try {
    const info = await stat(full)
    if (info.size > MANIFEST_LIMIT) {
      problems.push({ path: full, message: 'the skill file is larger than 1 MB', source: source.id })
      return undefined
    }
    raw = await readFile(full, 'utf8')
  } catch {
    return undefined
  }
  if (!raw.startsWith('---')) return undefined
  const parsed = parseDocument(raw)
  if ('error' in parsed) {
    problems.push({ path: full, message: parsed.error, source: source.id })
    return undefined
  }
  return {
    sourceId: source.id,
    label: source.label,
    priority: source.priority,
    slug: flatSlug,
    name: parsed.name,
    description: parsed.description,
    invocable: parsed.invocable,
    path: full,
    flat: true,
  }
}

async function isDirectory(path) {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

/** One row per skill name; the highest-priority source wins. */
function dedupe(skills) {
  const byName = new Map()
  const ordered = [...skills].sort((left, right) =>
    (left.priority ?? 0) - (right.priority ?? 0) || left.slug.localeCompare(right.slug) || left.label.localeCompare(right.label),
  )
  for (const skill of ordered) {
    const first = byName.get(skill.name)
    if (first !== undefined) {
      if (!first.alsoIn.includes(skill.label)) first.alsoIn.push(skill.label)
      continue
    }
    byName.set(skill.name, { ...skill, alsoIn: [] })
  }
  return [...byName.values()].sort((left, right) => left.name.localeCompare(right.name))
}

function cacheKey(options) {
  return [options.home ?? '', options.dshHome ?? '', options.agentsHome ?? '', options.ccSwitchStorage ?? ''].join('\u0000')
}

function nonEmpty(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}
