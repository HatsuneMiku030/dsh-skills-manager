/**
 * Third-party skills from skills.sh.
 *
 * skills.sh is a directory of Agent Skills; each skill is a folder with
 * `SKILL.md` (plus optional supporting files) inside a public GitHub repository.
 * Its JSON API needs a Vercel OIDC token a desktop plugin cannot mint, so this
 * module installs through the same public source the site's CLI uses: the
 * repository archive. No git, no npm, no execution — files are only written.
 *
 * @module dsh-skills-manager/registry
 */

import { rm } from 'node:fs/promises'
import { join, posix, sep } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { readTar, repositoryPath } from './archive.js'
import { SKILL_SLUG, installableRelative, normalizeRelative, writeSkillFiles } from './library.js'
import { parseDocument } from './skills.js'
import { paths, readJson, writeJson } from './state.js'

const SITE = 'https://www.skills.sh/'
const CODELOAD = 'https://codeload.github.com'
const USER_AGENT = 'dsh-skills-manager (+local desktop plugin)'

/** Refuse anything that could turn a repository into a disk-filling install. */
const LIMITS = { files: 200, fileBytes: 512 * 1024, totalBytes: 4 * 1024 * 1024 }
/** Archive download and unpack bounds; a skill repository is never this large. */
const MAX_ARCHIVE_BYTES = 32 * 1024 * 1024
const MAX_UNPACKED_BYTES = 64 * 1024 * 1024

const OWNER = /^[A-Za-z0-9_.-]{1,80}$/
const SLUG = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/

/** Site paths that are navigation, never `owner/repo/skill`. */
const NAVIGATION = new Set(['topic', 'agent', 'packs', 'docs', 'p', 'site', 'official', 'audits', 'security', 'b', 'api', 'trending', 'hot', 'about', 'contact', 'privacy', 'terms', 'login'])

/**
 * Parse a skills.sh link, a GitHub link, or an `owner/repo[#slug]` shorthand.
 * @param raw - user input from the page's add form.
 * @returns The repository and optional skill slug, or an error message.
 */
export function parseReference(raw) {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (text === '') return { error: '请输入 skills.sh 链接或 owner/repo' }
  let path = text
  const url = /^https?:\/\//i.test(text) ? safeUrl(text) : undefined
  if (url !== undefined) {
    const host = url.hostname.toLowerCase().replace(/^www\./, '')
    if (host !== 'skills.sh' && host !== 'github.com' && host !== 'codeload.github.com') {
      return { error: `暂只支持 skills.sh 与 github.com，收到 ${host}` }
    }
    path = `${url.pathname}${url.hash}`
  }
  const hashSplit = path.split('#')
  path = hashSplit[0]
  const segments = path.split('/').map((part) => part.trim()).filter((part) => part !== '')
  if (segments.length === 0) return { error: '链接里没有 owner/repo' }
  if (segments[0] === 'site') return { error: 'well-known 来源的技能暂不支持，请用 GitHub 仓库来源' }
  if (segments[0] === 'p') return { error: '技能包（pack）暂不支持，请安装其中单个技能或仓库' }
  if (NAVIGATION.has(segments[0].toLowerCase())) {
    return { error: `${segments[0]} 是网站导航页，不是技能；请打开具体技能的页面再复制链接` }
  }
  const [owner, repo, rest] = segments
  if (!OWNER.test(owner) || !OWNER.test(repo)) return { error: `owner/repo 不合法：${owner}/${repo}` }
  const slug = (rest ?? hashSplit[1] ?? '').trim().toLowerCase() || undefined
  if (slug !== undefined && !SLUG.test(slug)) return { error: `技能名不合法：${slug}` }
  return { owner, repo, slug }
}

/**
 * Fetch one repository's archive and read it as a tar.
 * @param repository - parsed owner/repo.
 * @param options - optional abort signal.
 * @returns Repository-relative files with their bytes.
 */
export async function fetchRepository(repository, options = {}) {
  const url = `${CODELOAD}/${repository.owner}/${repository.repo}/tar.gz/HEAD`
  const response = await fetch(url, {
    signal: options.signal,
    redirect: 'follow',
    headers: { 'user-agent': USER_AGENT, accept: 'application/x-gzip' },
  })
  if (response.status === 404) throw new Error(`仓库不存在或不可公开访问：${repository.owner}/${repository.repo}`)
  if (!response.ok) throw new Error(`下载仓库失败：HTTP ${response.status}`)
  const announced = Number(response.headers.get('content-length'))
  if (Number.isFinite(announced) && announced > MAX_ARCHIVE_BYTES) throw new Error('仓库归档过大')
  const archive = Buffer.from(await response.arrayBuffer())
  if (archive.length > MAX_ARCHIVE_BYTES) throw new Error('仓库归档过大')
  let unpacked
  try {
    unpacked = gunzipSync(archive, { maxOutputLength: MAX_UNPACKED_BYTES })
  } catch {
    throw new Error('仓库归档不是有效的 gzip 包，或解压后过大')
  }
  return readTar(unpacked).map((file) => ({ path: repositoryPath(file.path), data: file.data }))
}

/**
 * Group repository files into skill folders.
 *
 * A skill folder is any directory holding `SKILL.md`; every file under it
 * belongs to that skill, including subdirectories such as `reference/`. A skill
 * nested inside another skill's folder wins its own files first (deepest folder
 * claims first). Dot-directories and `node_modules` are skipped: they hold
 * tooling, and GitHub's own automation examples (`.automations/…`) would
 * otherwise look like skills.
 * @param files - repository-relative files.
 * @returns Skill folders with their relative files.
 */
export function collectSkillFolders(files) {
  const clean = files.filter((file) => typeof file.path === 'string' && file.path !== '' && isCleanPath(file.path))
  const manifests = new Set()
  for (const file of clean) {
    const segments = file.path.split('/')
    if (segments.length < 2) continue
    if (segments[segments.length - 1] !== 'SKILL.md') continue
    manifests.add(segments.slice(0, -1).join('/'))
  }
  const directories = [...manifests].sort((left, right) => right.split('/').length - left.split('/').length)
  const claimed = new Set()
  const skills = []
  for (const directory of directories) {
    const prefix = `${directory}/`
    const entries = clean.filter((file) => file.path.startsWith(prefix) && !claimed.has(file.path))
    if (entries.length === 0) continue
    for (const entry of entries) claimed.add(entry.path)
    const manifest = entries.find((file) => file.path === `${prefix}SKILL.md`)
    const parsed = parseDocument(manifest.data.toString('utf8'))
    const slug = posix.basename(directory)
    if ('error' in parsed) {
      skills.push({ slug, directory, error: parsed.error, entries, files: entries.length })
      continue
    }
    skills.push({
      slug,
      name: parsed.name,
      description: parsed.description,
      invocable: parsed.invocable,
      directory,
      entries,
      files: entries.length,
    })
  }
  skills.sort((left, right) => left.slug.localeCompare(right.slug))
  return skills
}

/** Repository paths must stay simple: no dot-segments, no packaged tooling. */
function isCleanPath(path) {
  return path.split('/').every((part) => part !== '' && !part.startsWith('.') && part !== 'node_modules')
}
/**
 * Scan a repository for installable skills.
 * @param reference - parsed owner/repo, optionally narrowed to one slug.
 * @param options - optional abort signal.
 * @returns The repository and every skill it publishes.
 */
export async function scanRepository(reference, options = {}) {
  const files = await fetchRepository(reference, options)
  const all = collectSkillFolders(files)
  const usable = all.filter((skill) => skill.error === undefined)
  const skipped = all.filter((skill) => skill.error !== undefined)
  const selected = reference.slug === undefined
    ? usable
    : usable.filter((skill) => skill.slug === reference.slug || skill.name === reference.slug)
  if (reference.slug !== undefined && selected.length === 0) {
    throw new Error(`仓库里没有名为 ${reference.slug} 的技能`)
  }
  return {
    owner: reference.owner,
    repo: reference.repo,
    source: `${reference.owner}/${reference.repo}`,
    skills: selected,
    skipped: skipped.map((skill) => ({ slug: skill.slug, error: skill.error })),
  }
}

/**
 * The files one scanned repository skill owns, relative to its folder.
 *
 * Both installation and update comparison go through this function, so a file
 * that installation drops can never make the stored hash permanently differ
 * from the remote one.
 * @param skill - a folder from `collectSkillFolders`.
 * @returns `{ relative, data }` records.
 */
export function skillFiles(skill) {
  const files = []
  for (const file of skill.entries ?? []) {
    if (typeof file.path !== 'string' || file.data === undefined) continue
    if (file.path !== skill.directory && !file.path.startsWith(`${skill.directory}/`)) continue
    const relative = file.path === skill.directory ? '' : file.path.slice(skill.directory.length + 1)
    if (relative === '') continue
    try {
      normalizeRelative(relative)
    } catch {
      continue
    }
    // Installation and the later disk hash must see the same set: drop OS
    // droppings, tooling directories, and paths Windows cannot round-trip.
    if (!installableRelative(relative)) continue
    files.push({ relative, data: file.data })
  }
  // On case-insensitive filesystems `Notes.md` and `notes.md` are one file; keep
  // the last archive entry, which is what installation would leave on disk.
  if (process.platform === 'win32' || process.platform === 'darwin') {
    const byCanonical = new Map()
    for (const file of files) byCanonical.set(file.relative.toLowerCase(), file)
    return [...byCanonical.values()]
  }
  return files
}

/**
 * Write one skill's files into the managed store.
 * @param skill - scanned skill with repository files.
 * @param source - `owner/repo` for bookkeeping.
 * @param origin - optional repository origin `{ owner, repo, directory }`.
 * @param options - `replace` allows replacing an existing folder (updates only).
 * @returns The registry entry written.
 */
export async function installSkill(skill, source, origin, options = {}) {
  if (!SLUG.test(skill.slug) || !SKILL_SLUG.test(skill.slug)) throw new Error(`技能目录名不合法：${skill.slug}`)
  const files = skillFiles(skill)
  if (files.length === 0) throw new Error(`技能 ${skill.slug} 没有可安装的文件`)
  if (files.length > LIMITS.files) throw new Error(`技能 ${skill.slug} 文件过多（${files.length}）`)
  let total = 0
  for (const file of files) {
    if (file.data.length > LIMITS.fileBytes) throw new Error(`技能 ${skill.slug} 里有超大文件（${file.relative}）`)
    total += file.data.length
  }
  if (total > LIMITS.totalBytes) throw new Error(`技能 ${skill.slug} 体积过大`)

  const written = await writeSkillFiles(skill.slug, files, { replace: options.replace === true })
  return {
    slug: skill.slug,
    name: skill.name,
    description: skill.description,
    source,
    directory: skill.directory,
    files: written.files,
    hash: written.hash,
    origin: normalizeOrigin(origin, source, skill.directory),
    installedAt: new Date().toISOString(),
  }
}

/**
 * Coerce bookkeeping into the current origin shape.
 *
 * `origin` describes where an update may come from: `{ kind: 'repo', owner,
 * repo, directory }` for a GitHub archive, `{ kind: 'local', path, agent,
 * sourceId }` for a copy of another agent's directory. Legacy entries without
 * one infer the repository from `source`.
 *
 * @param origin - stored or freshly computed origin.
 * @param source - `owner/repo` or a display string.
 * @param directory - repository-relative skill folder, if any.
 */
export function normalizeOrigin(origin, source, directory) {
  if (origin !== null && typeof origin === 'object') {
    if (origin.kind === 'repo') {
      const owner = typeof origin.owner === 'string' ? origin.owner : ''
      const repo = typeof origin.repo === 'string' ? origin.repo : ''
      if (OWNER.test(owner) && OWNER.test(repo)) {
        return { kind: 'repo', owner, repo, directory: typeof origin.directory === 'string' ? origin.directory : (directory ?? '') }
      }
    }
    if (origin.kind === 'local') {
      const path = typeof origin.path === 'string' ? origin.path : ''
      if (path !== '') {
        return {
          kind: 'local',
          path,
          agent: typeof origin.agent === 'string' ? origin.agent : '',
          sourceId: typeof origin.sourceId === 'string' ? origin.sourceId : '',
        }
      }
    }
  }
  const match = /^([A-Za-z0-9_.-]{1,80})\/([A-Za-z0-9_.-]{1,80})$/.exec(typeof source === 'string' ? source : '')
  if (match !== null) {
    return { kind: 'repo', owner: match[1], repo: match[2], directory: typeof directory === 'string' ? directory : '' }
  }
  return undefined
}


/** Read the registry bookkeeping of skills installed from the web. */
export async function readRegistry() {
  const document = await readJson(join(paths().dataDir, 'registry.json'), undefined)
  const skills = {}
  for (const [slug, value] of Object.entries(document?.skills ?? {})) {
    if (value === null || typeof value !== 'object') continue
    const source = typeof value.source === 'string' ? value.source : ''
    const directory = typeof value.directory === 'string' ? value.directory : ''
    skills[slug] = {
      slug,
      name: typeof value.name === 'string' ? value.name : slug,
      description: typeof value.description === 'string' ? value.description : '',
      source,
      directory,
      files: Number.isFinite(value.files) ? value.files : 0,
      hash: typeof value.hash === 'string' ? value.hash : '',
      origin: normalizeOrigin(value.origin, source, directory),
      installedAt: typeof value.installedAt === 'string' ? value.installedAt : '',
      updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : '',
    }
  }
  return { version: 1, skills }
}

/** Replace the registry bookkeeping. */
export async function writeRegistry(registry) {
  await writeJson(join(paths().dataDir, 'registry.json'), { version: 1, skills: registry.skills })
}

/**
 * Delete one installed skill's directory and its bookkeeping entry.
 * @param slug - installed skill slug.
 * @returns Whether anything was removed.
 */
export async function removeInstalledSkill(slug) {
  if (!SLUG.test(slug)) return false
  const target = join(paths().managedSkillsDir, slug)
  const root = paths().managedSkillsDir
  if (!target.startsWith(`${root}${sep}`)) return false
  await rm(target, { recursive: true, force: true })
  return true
}

let popularCache

/**
 * The skills listed on the skills.sh home page, as a starting point when the
 * user has no link at hand. The site renders its leaderboard links server-side,
 * so this parses those links — the JSON API needs a Vercel token.
 * @returns Popular skills, or an empty list plus a warning.
 */
export async function popularSkills() {
  if (popularCache !== undefined && Date.now() - popularCache.at < 10 * 60 * 1000) return popularCache.value
  let html
  try {
    const response = await fetch(SITE, { headers: { 'user-agent': USER_AGENT } })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    html = await response.text()
  } catch (error) {
    return { skills: [], warning: `读取 skills.sh 首页失败：${error instanceof Error ? error.message : String(error)}` }
  }
  const seen = new Set()
  const skills = []
  for (const match of html.matchAll(/href="\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)"/g)) {
    const [, owner, repo, slug] = match
    if (NAVIGATION.has(owner) || NAVIGATION.has(repo) || seen.has(`${owner}/${repo}/${slug}`)) continue
    seen.add(`${owner}/${repo}/${slug}`)
    skills.push({ id: `${owner}/${repo}/${slug}`, source: `${owner}/${repo}`, slug, url: `${SITE}${owner}/${repo}/${slug}` })
    if (skills.length >= 36) break
  }
  const value = { skills, warning: undefined }
  popularCache = { at: Date.now(), value }
  return value
}

function safeUrl(text) {
  try {
    return new URL(text)
  } catch {
    return undefined
  }
}
