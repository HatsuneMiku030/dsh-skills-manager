/**
 * Skill files on disk: bounded reads, content hashes, atomic writes, and backups.
 *
 * Everything here works on one skill folder. Reads follow directory symlinks (a
 * shared store such as CC Switch may link a skill into an app directory) but
 * refuse to escape the root, loop, or grow past {@link LIMITS}. Writes always
 * land in the manager's own store and are committed by rename, so a failed write
 * never leaves a half-replaced skill behind.
 *
 * @module dsh-skills-manager/library
 */

import { createHash } from 'node:crypto'
import { chmod, cp, lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, sep } from 'node:path'
import { paths } from './state.js'

/** Local import limits. Remote archives keep their stricter limits in `registry.js`. */
export const LIMITS = { files: 500, fileBytes: 2 * 1024 * 1024, totalBytes: 20 * 1024 * 1024, depth: 12 }

/** Directory names that never belong to a skill body. */
const SKIP_DIRECTORIES = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', '.mypy_cache', '.pytest_cache'])
/** Operating-system droppings that would otherwise make every hash different. */
const SKIP_FILES = new Set(['.DS_Store', 'Thumbs.db'])

/** A skill directory name: the same kebab-case grammar DSH accepts. */
export const SKILL_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** The looser folder grammar older installs may have used (`foo.bar`, `foo_bar`). */
const SAFE_FOLDER = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/

/**
 * The skip rules {@link readSkillFiles} applies while walking a skill folder.
 * Repository installation uses the same predicate so the remote hash covers
 * exactly the files the installed folder will contain.
 * @param relative - a skill-relative path.
 */
export function ignoredRelativePath(relative) {
  const parts = String(relative).replaceAll('\\', '/').split('/')
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index]
    // readSkillFiles applies SKIP_FILES before the directory check, so a
    // directory named e.g. `Thumbs.db` is ignored in any position.
    if (SKIP_FILES.has(part)) return true
    if (index < parts.length - 1 && (SKIP_DIRECTORIES.has(part) || part.startsWith('.git'))) return true
  }
  return false
}

/**
 * Whether a relative path can be installed and read back unchanged everywhere.
 *
 * Windows silently turns `name:stream` into an alternate data stream, and
 * trailing dots/spaces or reserved punctuation do not round-trip through
 * `readdir`, which would leave installation and hashing with different file
 * sets on that platform.
 * @param relative - a skill-relative path.
 */
export function installableRelative(relative) {
  if (ignoredRelativePath(relative)) return false
  if (process.platform !== 'win32') return true
  for (const part of String(relative).replaceAll('\\', '/').split('/')) {
    if (/[<>:"|?*]/.test(part)) return false
    if (/[ .]$/.test(part)) return false
  }
  return true
}

/**
 * Normalize a skill-relative path to forward slashes and refuse escapes.
 * @param relative - a path inside a skill folder.
 * @returns The normalized path.
 */
export function normalizeRelative(relative) {
  const text = String(relative).replaceAll('\\', '/')
  if (text === '') throw new Error('empty file path')
  if (text.startsWith('/') || /^[A-Za-z]:/.test(text)) throw new Error(`absolute path refused: ${text}`)
  const parts = text.split('/')
  if (parts.some((part) => part === '' || part === '.' || part === '..')) throw new Error(`unsafe path refused: ${text}`)
  return parts.join('/')
}

/**
 * SHA-256 over sorted relative paths and file contents.
 *
 * Paths are case-folded on Windows and macOS because those filesystems cannot
 * distinguish `Ref/a.md` from `ref/a.md`; without this an archive with a
 * case-only difference would hash differently from the folder it produced.
 * Field lengths prefix each value, so no two file lists share a digest by
 * concatenation accident.
 *
 * @param files - `{ relative, data }` records.
 * @returns A lowercase hex digest.
 */
export function hashFiles(files) {
  const hash = createHash('sha256')
  let normalized = files.map((file) => ({
    path: canonicalPath(file.relative),
    data: Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data),
  }))
  if (process.platform === 'win32' || process.platform === 'darwin') {
    // The store cannot hold two paths that differ only by case; hash the same
    // single file installation would leave, even when the origin can.
    const byPath = new Map()
    for (const file of normalized) byPath.set(file.path, file)
    normalized = [...byPath.values()]
  }
  normalized.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0))
  for (const file of normalized) {
    hash.update(String(file.path.length))
    hash.update('\0')
    hash.update(file.path)
    hash.update('\0')
    hash.update(String(file.data.length))
    hash.update('\0')
    hash.update(file.data)
  }
  return hash.digest('hex')
}

function canonicalPath(relative) {
  const normalized = String(relative).replaceAll('\\', '/')
  return process.platform === 'win32' || process.platform === 'darwin' ? normalized.toLowerCase() : normalized
}

/**
 * Hash one skill folder as it is on disk.
 * @param directory - the skill folder.
 * @param limits - optional overrides for {@link LIMITS}.
 * @returns The content hash.
 */
export async function hashDirectory(directory, limits = LIMITS) {
  const { files } = await readSkillFiles(directory, { limits })
  return hashFiles(files)
}

/**
 * Read one skill folder into memory.
 * @param directory - the skill folder.
 * @param options - optional limits.
 * @returns `{ files, bytes }`, each file `{ relative, data, mode }` in forward-slash form.
 */
export async function readSkillFiles(directory, options = {}) {
  const limits = { ...LIMITS, ...(options.limits ?? {}) }
  const rootStat = await stat(directory)
  if (!rootStat.isDirectory()) throw new Error(`not a skill directory: ${directory}`)
  const budget = { files: 0, bytes: 0 }
  const rootReal = await realpath(directory).catch(() => directory)
  const visited = new Set([rootReal])
  const files = []
  await walk(directory, '', files, budget, limits, visited, rootReal, 0)
  if (files.length === 0) throw new Error('the skill folder has no files')
  return { files, bytes: budget.bytes }
}

async function walk(directory, prefix, files, budget, limits, visited, rootReal, depth) {
  if (depth > limits.depth) throw new Error(`skill folder nests deeper than ${limits.depth} levels`)
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    throw new Error(`could not read ${directory}: ${message(error)}`)
  }
  entries.sort((left, right) => left.name.localeCompare(right.name))
  for (const entry of entries) {
    if (SKIP_FILES.has(entry.name)) continue
    if (entry.name === '.') continue
    const full = join(directory, entry.name)
    const relative = normalizeRelative(prefix === '' ? entry.name : `${prefix}/${entry.name}`)
    let target = entry
    if (entry.isSymbolicLink()) {
      // A linked skill directory is normal (CC Switch syncs by link); follow it,
      // but never read a link that points outside this skill or a broken one.
      const real = await realpath(full).catch(() => undefined)
      if (real === undefined || !inside(real, rootReal)) continue
      try {
        target = await stat(real)
      } catch {
        continue
      }
    }
    if (target.isDirectory()) {
      if (SKIP_DIRECTORIES.has(entry.name) || entry.name.startsWith('.git')) continue
      const real = await realpath(full).catch(() => full)
      if (!inside(real, rootReal)) continue
      if (visited.has(real)) throw new Error(`symbolic link loop at ${relative}`)
      visited.add(real)
      await walk(full, relative, files, budget, limits, visited, rootReal, depth + 1)
      visited.delete(real)
      continue
    }
    if (!target.isFile()) continue
    if (budget.files >= limits.files) throw new Error(`the skill has more than ${limits.files} files`)
    const info = await stat(full)
    if (info.size > limits.fileBytes) throw new Error(`file too large (${(info.size / 1024 / 1024).toFixed(1)} MB): ${relative}`)
    if (budget.bytes + info.size > limits.totalBytes) throw new Error(`the skill is larger than ${Math.round(limits.totalBytes / 1024 / 1024)} MB`)
    const data = await readFile(full)
    budget.files += 1
    budget.bytes += data.length
    files.push({ relative, data, mode: info.mode & 0o777 })
  }
}

/**
 * Read a flat `<name>.md` skill as a one-file skill folder.
 * @param file - the instruction file.
 * @returns `{ files }` with the content under `SKILL.md`.
 */
export async function readFlatSkill(file) {
  const info = await stat(file)
  if (info.size > LIMITS.fileBytes) throw new Error(`file too large: ${file}`)
  return { files: [{ relative: 'SKILL.md', data: await readFile(file), mode: info.mode & 0o777 }], bytes: info.size }
}

/**
 * Write one skill into the managed store, atomically.
 *
 * The new copy is written to a temporary sibling first. An existing skill is
 * renamed aside and removed only after the new copy is in place, so an
 * interrupted update leaves either the old folder or the new one, never a mix.
 *
 * @param slug - target folder name.
 * @param files - `{ relative, data, mode }` records.
 * @param options - `replace` allows overwriting an existing folder.
 * @returns `{ directory, files, hash, bytes }`.
 */
export async function writeSkillFiles(slug, files, options = {}) {
  if (!SKILL_SLUG.test(slug)) throw new Error(`invalid skill name: ${slug}`)
  if (!Array.isArray(files) || files.length === 0) throw new Error('the skill has no files')
  if (files.length > LIMITS.files) throw new Error(`the skill has more than ${LIMITS.files} files`)
  let total = 0
  const normalized = []
  for (const file of files) {
    const relative = normalizeRelative(file.relative)
    const data = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data)
    if (data.length > LIMITS.fileBytes) throw new Error(`file too large: ${relative}`)
    total += data.length
    if (total > LIMITS.totalBytes) throw new Error(`the skill is larger than ${Math.round(LIMITS.totalBytes / 1024 / 1024)} MB`)
    normalized.push({ relative, data, mode: file.mode })
  }

  let installable = normalized.filter((file) => installableRelative(file.relative))
  if (process.platform === 'win32' || process.platform === 'darwin') {
    const byCanonical = new Map()
    for (const file of installable) byCanonical.set(file.relative.toLowerCase(), file)
    installable = [...byCanonical.values()]
  }
  if (installable.length === 0) throw new Error('the skill has no installable files')

  const root = paths().managedSkillsDir
  const target = join(root, slug)
  if (!target.startsWith(`${root}${sep}`)) throw new Error('install path escapes the managed store')
  const suffix = `${process.pid}-${Math.random().toString(36).slice(2, 8) || '0'}`
  const temporary = join(root, `.tmp-${slug}-${suffix}`)
  const previous = join(root, `.old-${slug}-${suffix}`)
  await mkdir(root, { recursive: true })
  await rm(temporary, { recursive: true, force: true })
  await mkdir(temporary, { recursive: true })
  try {
    for (const file of installable) {
      const destination = join(temporary, ...file.relative.split('/'))
      if (!destination.startsWith(`${temporary}${sep}`)) throw new Error('install path escapes the skill folder')
      await mkdir(dirname(destination), { recursive: true })
      await writeFile(destination, file.data)
      if (typeof file.mode === 'number' && file.mode !== 0 && process.platform !== 'win32') {
        try {
          await chmod(destination, file.mode)
        } catch {
          // Permissions are a nicety; the content already landed.
        }
      }
    }
    // Hash the temporary copy before touching the live folder. It contains the
    // same files the target will, and a read failure here aborts the install
    // instead of leaving registry and disk disagreeing.
    const hash = await hashDirectory(temporary)
    let movedAside = false
    if (options.replace !== true) {
      const exists = await lstat(target).then(() => true, () => false)
      if (exists) throw new Error(`a skill named ${slug} already exists`)
    } else {
      const exists = await lstat(target).then(() => true, () => false)
      if (exists) {
        // A locked target (antivirus, indexer) must surface as an error; the
        // temporary copy is cleaned up and the old folder stays in place.
        await rename(target, previous)
        movedAside = true
      }
    }
    try {
      await rename(temporary, target)
    } catch (error) {
      if (movedAside) await rename(previous, target).catch(() => {})
      throw error
    }
    if (movedAside) await rm(previous, { recursive: true, force: true }).catch(() => {})
    return { directory: target, files: installable.length, hash, bytes: total }
  } catch (error) {
    await rm(temporary, { recursive: true, force: true }).catch(() => {})
    throw error
  }
}

/**
 * Read one skill folder and install it into the managed store.
 * @param slug - target folder name.
 * @param sourceDirectory - the folder to copy.
 * @param options - `replace` as for {@link writeSkillFiles}.
 */
export async function installDirectory(slug, sourceDirectory, options = {}) {
  const { files, bytes } = await readSkillFiles(sourceDirectory)
  const written = await writeSkillFiles(slug, files, options)
  return { ...written, bytes }
}

/**
 * Back up one managed skill before it is replaced or removed.
 * @param slug - the skill folder name.
 * @returns The backup directory, or undefined when the skill is absent.
 */
export async function backupSkill(slug) {
  if (!SAFE_FOLDER.test(slug)) return undefined
  const source = join(paths().managedSkillsDir, slug)
  try {
    await lstat(source)
  } catch {
    return undefined
  }
  const stamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-')
  const root = join(paths().backupsDir, slug)
  const destination = join(root, stamp)
  await mkdir(root, { recursive: true })
  await cp(source, destination, { recursive: true, force: true, errorOnExist: false })
  await pruneBackups(root)
  return destination
}

/** Keep the most recent backups of one skill; older copies are disposable. */
async function pruneBackups(root, keep = 5) {
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch {
    return
  }
  const stamps = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort().reverse()
  for (const name of stamps.slice(keep)) {
    await rm(join(root, name), { recursive: true, force: true }).catch(() => {})
  }
}

/**
 * Recover from an interrupted atomic write: remove temporary folders, and
 * restore a skill that was renamed aside when no replacement made it in.
 * Runs once at plugin start; never throws.
 */
export async function cleanupManagedTemps() {
  const root = paths().managedSkillsDir
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    if (entry.name.startsWith('.tmp-')) {
      await rm(join(root, entry.name), { recursive: true, force: true }).catch(() => {})
      continue
    }
    if (!entry.name.startsWith('.old-')) continue
    const match = /^\.old-(.+?)-\d+-[a-z0-9]+$/.exec(entry.name)
    const slug = match?.[1]
    if (slug === undefined || !SKILL_SLUG.test(slug)) {
      // Unknown layout: leave it hidden rather than delete a possible only copy.
      continue
    }
    const target = join(root, slug)
    const absent = await lstat(target).then(() => false, () => true)
    if (!absent) {
      await rm(join(root, entry.name), { recursive: true, force: true }).catch(() => {})
      continue
    }
    await rename(join(root, entry.name), target).catch(() => {})
  }
}

/** Present a path with forward slashes for the page. */
export function displayPath(path) {
  return String(path).replaceAll('\\', '/')
}

function message(error) {
  return error instanceof Error ? error.message : String(error)
}

/** Whether a resolved path stays inside one resolved skill root. */
function inside(candidate, root) {
  const normal = (path) => (process.platform === 'win32' ? path.toLowerCase() : path)
  const here = normal(candidate)
  const base = normal(root)
  return here === base || here.startsWith(`${base}${sep}`)
}
