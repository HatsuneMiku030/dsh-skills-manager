/**
 * Importing skills from another agent, and keeping imported copies current.
 *
 * Two origins are supported, matching CC Switch's model:
 * - `repo` — the skill came from a public GitHub archive through the registry,
 *   so an update re-reads the repository and compares content hashes;
 * - `local` — the skill is a copy of a folder (or flat `.md`) owned by another
 *   agent, so an update re-reads that origin and compares content hashes.
 *
 * A hash covers sorted relative paths plus bytes, so timestamps never matter.
 * Updating replaces the managed folder only after a backup is written.
 *
 * @module dsh-skills-manager/updates
 */

import { lstat, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { SKILL_SLUG, backupSkill, hashDirectory, hashFiles, readFlatSkill, readSkillFiles, writeSkillFiles } from './library.js'
import { collectSkillFolders, fetchRepository, installSkill, readRegistry, skillFiles, writeRegistry } from './registry.js'
import { parseDocument } from './skills.js'
import { paths, readJson, writeJson } from './state.js'

/** The update states the page renders. */
export const UPDATE_STATUS = ['current', 'update', 'missing', 'gone', 'error', 'unknown']

/** Read the last update check. */
export async function readUpdates() {
  const document = await readJson(paths().updatesPath, undefined)
  const entries = {}
  for (const [slug, value] of Object.entries(document?.entries ?? {})) {
    if (value === null || typeof value !== 'object') continue
    const status = UPDATE_STATUS.includes(value.status) ? value.status : 'unknown'
    entries[slug] = {
      status,
      checkedAt: typeof value.checkedAt === 'string' ? value.checkedAt : '',
      error: typeof value.error === 'string' && value.error !== '' ? value.error : undefined,
    }
  }
  return {
    version: 1,
    checkedAt: typeof document?.checkedAt === 'string' ? document.checkedAt : null,
    entries,
  }
}

/** Replace the update check. */
export async function writeUpdates(document) {
  await writeJson(paths().updatesPath, {
    version: 1,
    checkedAt: document.checkedAt ?? null,
    entries: document.entries ?? {},
  })
}

/** Count one update document. */
export function updateCounts(document) {
  const counts = { total: 0, updatable: 0, current: 0, missing: 0, gone: 0, error: 0, unknown: 0 }
  for (const entry of Object.values(document?.entries ?? {})) {
    counts.total += 1
    if (entry.status === 'update') counts.updatable += 1
    else if (entry.status === 'current') counts.current += 1
    else if (entry.status === 'missing') counts.missing += 1
    else if (entry.status === 'gone') counts.gone += 1
    else if (entry.status === 'error') counts.error += 1
    else counts.unknown += 1
  }
  return counts
}

/**
 * Import one scanned external skill into the managed store.
 * @param skill - a row from `scanExternal()`.
 * @returns The registry entry.
 */
export async function importLocalSkill(skill) {
  const name = typeof skill?.name === 'string' ? skill.name : ''
  if (!SKILL_SLUG.test(name)) throw new Error(`技能名不合法：${name}`)
  const target = join(paths().managedSkillsDir, name)
  if (await exists(target)) throw new Error(`同名技能已存在：${name}`)
  const files = skill.flat === true ? (await readFlatSkill(skill.path)).files : (await readSkillFiles(skill.path)).files
  const manifest = files.find((file) => file.relative === 'SKILL.md')
  if (manifest === undefined) throw new Error(`技能缺少 SKILL.md：${name}`)
  const parsed = parseDocument(manifest.data.toString('utf8'))
  if ('error' in parsed) throw new Error(`SKILL.md 无法解析：${parsed.error}`)
  if (parsed.name !== name) throw new Error(`技能名与目录不一致：${parsed.name} ≠ ${name}`)
  const written = await writeSkillFiles(name, files, { replace: false })
  return {
    slug: name,
    name,
    description: parsed.description,
    source: `local:${skill.sourceId ?? ''}`,
    directory: skill.path,
    files: written.files,
    hash: written.hash,
    origin: {
      kind: 'local',
      path: skill.path,
      agent: typeof skill.label === 'string' ? skill.label : '',
      sourceId: typeof skill.sourceId === 'string' ? skill.sourceId : '',
    },
    installedAt: new Date().toISOString(),
    updatedAt: '',
  }
}

/**
 * Compare every imported skill with its origin.
 * @param options - `fetchRepository` override for tests, `signal` / `timeoutMs` for the archive fetch.
 * @returns The written `{ checkedAt, entries }` document.
 */
export async function checkUpdates(options = {}) {
  const registry = await readRegistry()
  const entries = Object.values(registry.skills)
  const result = {}
  const fetcher = options.fetchRepository ?? fetchRepository
  const archives = new Map()

  const repos = new Map()
  for (const entry of entries) {
    if (entry.origin?.kind !== 'repo') continue
    const key = `${entry.origin.owner}/${entry.origin.repo}`
    const list = repos.get(key) ?? []
    list.push(entry)
    repos.set(key, list)
  }

  for (const [key, repoEntries] of repos) {
    const first = repoEntries[0].origin
    let scanned = archives.get(key)
    if (scanned === undefined) {
      try {
        const files = await fetcher({ owner: first.owner, repo: first.repo }, { signal: signalFor(options) })
        scanned = collectSkillFolders(files)
      } catch (error) {
        for (const entry of repoEntries) {
          result[entry.slug] = { status: 'error', checkedAt: nowIso(), error: message(error) }
        }
        continue
      }
      archives.set(key, scanned)
    }
    for (const entry of repoEntries) {
      try {
        result[entry.slug] = await compareRepoEntry(entry, scanned)
      } catch (error) {
        result[entry.slug] = { status: 'error', checkedAt: nowIso(), error: message(error) }
      }
    }
  }

  for (const entry of entries) {
    if (entry.origin?.kind === 'repo') continue
    if (entry.origin?.kind !== 'local') {
      result[entry.slug] = { status: 'unknown', checkedAt: nowIso(), error: '这条记录没有来源，无法检查更新' }
      continue
    }
    try {
      result[entry.slug] = await compareLocalEntry(entry)
    } catch (error) {
      result[entry.slug] = { status: 'error', checkedAt: nowIso(), error: message(error) }
    }
  }

  const document = { version: 1, checkedAt: nowIso(), entries: result }
  await writeUpdates(document)
  return document
}

async function compareRepoEntry(entry, scanned) {
  const broken = brokenRepoSkill(scanned, entry)
  if (broken !== undefined) return { status: 'error', checkedAt: nowIso(), error: broken.error }
  const skill = findRepoSkill(scanned, entry)
  if (skill === undefined) return { status: 'gone', checkedAt: nowIso() }
  const remoteHash = hashFiles(filesOfRepoSkill(skill))
  const currentHash = await currentHashOf(entry.slug)
  if (currentHash === undefined) return { status: 'missing', checkedAt: nowIso() }
  return { status: remoteHash === currentHash ? 'current' : 'update', checkedAt: nowIso() }
}

async function compareLocalEntry(entry) {
  const origin = entry.origin.path
  let sourceHash
  try {
    // Follow a symlink/junction: CC Switch and its app directories are linked.
    const info = await stat(origin)
    if (info.isDirectory()) sourceHash = await hashDirectory(origin)
    else if (info.isFile()) sourceHash = hashFiles((await readFlatSkill(origin)).files)
    else return { status: 'missing', checkedAt: nowIso() }
  } catch {
    return { status: 'missing', checkedAt: nowIso() }
  }
  const currentHash = await currentHashOf(entry.slug)
  if (currentHash === undefined) return { status: 'missing', checkedAt: nowIso() }
  return { status: sourceHash === currentHash ? 'current' : 'update', checkedAt: nowIso() }
}

async function currentHashOf(slug) {
  try {
    return await hashDirectory(join(paths().managedSkillsDir, slug))
  } catch {
    return undefined
  }
}

/**
 * Replace imported skills with their current source content.
 * @param slugs - skill slugs; empty or omitted updates every skill marked updatable.
 * @param options - `fetchRepository` override for tests, `signal` / `timeoutMs` for the archive fetch.
 * @returns `{ updated, failed, updates }`.
 */
export async function applyUpdates(slugs, options = {}) {
  const registry = await readRegistry()
  const updates = await readUpdates()
  const requested = Array.isArray(slugs) && slugs.length > 0
    ? [...new Set(slugs.filter((slug) => typeof slug === 'string' && slug !== ''))]
    : Object.entries(updates.entries).filter(([, entry]) => entry.status === 'update').map(([slug]) => slug)
  const fetcher = options.fetchRepository ?? fetchRepository
  const archives = new Map()
  const updated = []
  const failed = []

  for (const slug of requested) {
    const entry = registry.skills[slug]
    if (entry === undefined) {
      failed.push({ slug, error: '没有这个已导入技能' })
      continue
    }
    try {
      // Read and verify the source first: nothing on disk changes until the
      // replacement is known good, and the backup is written before the swap.
      const plan = entry.origin?.kind === 'repo'
        ? await planFromRepo(entry, fetcher, archives, options)
        : await planFromLocal(entry)
      const backup = await backupSkill(slug)
      let fresh
      if (plan.kind === 'repo') {
        fresh = await installSkill({ ...plan.skill, slug: entry.slug, name: entry.name }, entry.source, entry.origin, { replace: true })
      } else {
        const written = await writeSkillFiles(entry.slug, plan.files, { replace: true })
        fresh = { description: plan.description, hash: written.hash, files: written.files }
      }
      registry.skills[slug] = {
        ...entry,
        ...fresh,
        slug: entry.slug,
        name: entry.name,
        description: fresh.description ?? entry.description,
        origin: entry.origin,
        installedAt: entry.installedAt,
        updatedAt: nowIso(),
      }
      updates.entries[slug] = { status: 'current', checkedAt: nowIso() }
      updated.push({ slug, backup })
    } catch (error) {
      failed.push({ slug, error: message(error) })
    }
  }

  await writeRegistry(registry)
  updates.checkedAt = nowIso()
  await writeUpdates(updates)
  return { updated, failed, updates }
}

async function planFromRepo(entry, fetcher, archives, options) {
  const key = `${entry.origin.owner}/${entry.origin.repo}`
  let scanned = archives.get(key)
  if (scanned === undefined) {
    const files = await fetcher({ owner: entry.origin.owner, repo: entry.origin.repo }, { signal: signalFor(options) })
    scanned = collectSkillFolders(files)
    archives.set(key, scanned)
  }
  const broken = brokenRepoSkill(scanned, entry)
  if (broken !== undefined) throw new Error(`来源技能的 SKILL.md 无法解析：${broken.error}`)
  const skill = findRepoSkill(scanned, entry)
  if (skill === undefined) throw new Error('来源仓库里已经没有这个技能')
  if (skill.name !== entry.name) throw new Error(`来源里技能改名为 ${skill.name}，请移除后重新安装`)
  return { kind: 'repo', skill }
}

async function planFromLocal(entry) {
  const origin = entry.origin.path
  const info = await stat(origin)
  const files = info.isDirectory() ? (await readSkillFiles(origin)).files : (await readFlatSkill(origin)).files
  const manifest = files.find((file) => file.relative === 'SKILL.md')
  if (manifest === undefined) throw new Error('来源技能缺少 SKILL.md')
  const parsed = parseDocument(manifest.data.toString('utf8'))
  if ('error' in parsed) throw new Error(`来源 SKILL.md 无法解析：${parsed.error}`)
  if (parsed.name !== entry.name) throw new Error(`来源技能改名为 ${parsed.name}，请移除后重新安装`)
  return { kind: 'local', files, description: parsed.description }
}

function findRepoSkill(scanned, entry) {
  return scanned.find((skill) => {
    if (skill.error !== undefined) return false
    if (entry.origin?.directory !== undefined && entry.origin.directory !== '' && skill.directory === entry.origin.directory) return true
    if (entry.directory !== '' && skill.directory === entry.directory) return true
    return skill.name === entry.name || skill.slug === entry.slug
  })
}

function brokenRepoSkill(scanned, entry) {
  return scanned.find((skill) => {
    if (skill.error === undefined) return false
    if (entry.origin?.directory !== undefined && entry.origin.directory !== '' && skill.directory === entry.origin.directory) return true
    if (entry.directory !== '' && skill.directory === entry.directory) return true
    return skill.slug === entry.slug
  })
}

function filesOfRepoSkill(skill) {
  return skillFiles(skill)
}

function signalFor(options) {
  if (options?.signal !== undefined) return options.signal
  const timeout = Number.isFinite(options?.timeoutMs) ? options.timeoutMs : 30_000
  try {
    return AbortSignal.timeout(timeout)
  } catch {
    return undefined
  }
}

function nowIso() {
  return new Date().toISOString()
}

async function exists(path) {
  try {
    await lstat(path)
    return true
  } catch {
    return false
  }
}

function message(error) {
  return error instanceof Error ? error.message : String(error)
}
