/**
 * Skills 管理 — one place to group, scope, and switch every non-official skill.
 *
 * DSH publishes a skill that lives in a standard discovery root to every
 * conversation, and no plugin can withhold it there. This manager therefore owns
 * its skills: they live under its own root (or the .NET installer's), and this
 * plugin is the only publisher. Groups form an unlimited-depth tree, and
 * publication is decided per conversation from the tree plus that conversation's
 * own selection.
 *
 * @module dsh-skills-manager
 */

import { readFile } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ManagedSkillsProvider } from './lib/provider.js'
import { WorkspaceSkillsProvider } from './lib/preset-provider.js'
import { loadManaged, nextOrder } from './lib/reconcile.js'
import { loadScopeLibrary, setSkillFileEnabled } from './lib/skills.js'
import { bundleVersion, exportPluginZip } from './lib/export.js'
import { backupSkill, cleanupManagedTemps } from './lib/library.js'
import { invalidateExternal, scanExternal } from './lib/external.js'
import { applyUpdates, checkUpdates, importLocalSkill, readUpdates, updateCounts, writeUpdates } from './lib/updates.js'
import {
  installSkill,
  parseReference,
  popularSkills,
  readRegistry,
  removeInstalledSkill,
  scanRepository,
  writeRegistry,
} from './lib/registry.js'
import { appendHistory, paths } from './lib/state.js'
import { cancelUsageFlush, flushUsage, loadUsage, noteSkillCall, recordSkillUsage, settleSkillCall, usageFor } from './lib/usage.js'
import {
  byOrder,
  effectiveSkills,
  groupFlags,
  legalParents,
  moveNodes,
  newGroupId,
  readSessions,
  skillFlags,
  writeSessions,
  writeTree,
} from './lib/tree.js'

const ROOT = fileURLToPath(new URL('.', import.meta.url))
const BASE = '/skills-manager'
const STATIC = join(ROOT, 'ui')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
}

/** Plugin and Loader row name. */
export const name = 'skills-manager'

/** Services this plugin registers into. */
export const inject = ['skills', 'webServer']

/**
 * Mount the manager page and the publishing gate.
 * @param ctx - the plugin's Cordis context.
 */
export function apply(ctx) {
  // A crash during an atomic write can leave a `.tmp-*` / `.old-*` folder next to
  // the real skills; clearing them at start keeps discovery clean.
  void cleanupManagedTemps().catch(() => {})

  // The last update check is small and read on every page state; keep it at hand
  // and refresh it after a check or an apply.
  let updatesDoc = { version: 1, checkedAt: null, entries: {} }
  let updatesTouched = false
  const updatesReady = readUpdates().then((document) => {
    if (!updatesTouched) updatesDoc = document
  }).catch(() => {})

  // Imports, updates, and tree mutations write the same documents; one at a
  // time prevents a write based on a stale snapshot from reverting another.
  let libraryTask = null
  const exclusive = async (work) => {
    if (libraryTask !== null) throw httpError(409, '另一个导入或更新任务正在进行，请稍候')
    libraryTask = work()
    try {
      return await libraryTask
    } finally {
      libraryTask = null
    }
  }

  // Tree mutations are serialized with imports and updates, so a write based on
  // a tree snapshot can never revert a toggle made while a scan was running.
  const mutateView = async (res, query, work) => {
    const extra = await exclusive(work)
    return sendJson(res, 200, { ok: true, ...(extra ?? {}), state: await currentView(query) })
  }

  let registration
  ctx.skills.registerProvider((control) => {
    registration = control
    return new ManagedSkillsProvider(ctx, control, { providerName: 'skills-manager' })
  })

  // Workspace skills are owned by DSH's preset-level filesystem provider. A
  // candidate in this plugin's global layer can never win that name, so mount a
  // second provider through each preset's own scope key: inside that layer it
  // wins, and a disabled / deselected workspace skill is published hidden.
  const presetProviders = []
  const presetLeases = []
  const mountPresetProviders = async () => {
    const presets = ctx.get('agentPresets')
    if (presets === null || presets === undefined || typeof presets.acquireScope !== 'function') return
    const scopeLib = loadScopeLibrary()
    if (scopeLib === undefined) {
      ctx.logger.warn('skills-manager: @deepseek-ai/dsh-scope is unavailable; workspace skills stay file-switched only')
      return
    }
    const roster = await presets.list()
    for (const preset of roster) {
      const id = preset?.id
      if (typeof id !== 'string' || id === '' || preset.broken !== undefined) continue
      try {
        const lease = await presets.acquireScope(id)
        const scope = scopeLib.createScope(ctx, lease.key)
        const unregister = scope.ctx.skills.registerProvider((control) => {
          presetProviders.push(control)
          return new WorkspaceSkillsProvider(scope.ctx, control, { providerName: 'skills-manager-workspace' })
        })
        presetLeases.push({ scope, lease, unregister })
      } catch (error) {
        ctx.logger.warn(`skills-manager: preset ${id} scope unavailable: ${message(error)}`)
      }
    }
  }
  void mountPresetProviders().catch((error) => {
    ctx.logger.warn(`skills-manager: workspace providers not mounted: ${message(error)}`)
  })
  ctx.effect(() => () => {
    for (const entry of presetLeases.splice(0)) {
      try {
        const disposer = entry.unregister
        if (typeof disposer === 'function') void Promise.resolve(disposer()).catch(() => {})
      } catch {
        // Teardown must not throw.
      }
      try { void Promise.resolve(entry.scope.dispose()).catch(() => {}) } catch {}
      try {
        const close = entry.lease?.[Symbol.asyncDispose]
        if (typeof close === 'function') void Promise.resolve(close.call(entry.lease)).catch(() => {})
        else if (typeof entry.lease?.dispose === 'function') void Promise.resolve(entry.lease.dispose()).catch(() => {})
      } catch {}
    }
  })
  /**
   * Invalidate the published catalog.
   *
   * The web client caches each session's skill catalog for the `/` menu and only
   * drops it on `plugin-manager/changed`, `agent-preset/selected`, or a
   * connection reset. Without this announcement a switch made here would not
   * show up in `/` until the app restarted.
   */
  const refresh = () => {
    registration?.invalidate()
    for (const control of presetProviders) control?.invalidate?.()
    try {
      // Use the declared PluginChange reason; listeners interested in a refreshed
      // catalog (the web picker, this plugin's own picker) react to the event itself.
      ctx.emit('plugin-manager/changed', { reason: 'plugin' })
    } catch {
      // Only the picker's cache benefits; never fail a mutation over it.
    }
  }

  const currentView = async (query) => {
    const sessionId = typeof query.get('sessionId') === 'string' && query.get('sessionId') !== '' ? query.get('sessionId') : undefined
    const asked = typeof query.get('cwd') === 'string' && query.get('cwd') !== '' ? query.get('cwd') : undefined
    const cwd = asked ?? sessionWorkingDirectory(ctx, sessionId)
    const cwds = await projectCwds(ctx, cwd)
    const [{ tree, discovered }, sessions, registry] = await Promise.all([loadManaged(cwds), readSessions(), readRegistry()])
    await updatesReady
    return buildState({ tree, discovered, sessions, registry, sessionId, cwd, cwds, updates: updatesDoc })
  }

  // Which skills each conversation actually loaded. The Host learns it from
  // Session events (`tool/call` for the `skill` tool), so no provider
  // bookkeeping is involved and the record survives restarts.
  let usageReady = false
  void loadUsage()
    .then(() => { usageReady = true })
    .catch(() => { usageReady = true })
  ctx.on('session/event', (session, event) => {
    if (!usageReady) return
    const sessionId = session?.id ?? session?.session?.id
    const data = event?.data
    if (event?.type === 'tool/call') {
      if (data?.name !== 'skill') return
      const name = skillNameFromArguments(data.arguments)
      if (name === undefined) return
      noteSkillCall(sessionId, data.callId, Number(data.turn), name)
      return
    }
    if (event?.type === 'tool/result') {
      settleSkillCall(sessionId, data?.message?.toolCallId, data?.message?.isError !== true)
    }
  })
  ctx.effect(() => () => {
    cancelUsageFlush()
    void flushUsage()
  })

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: BASE,
    async handler(req, res) {
      const url = new URL(req.url ?? '/', 'http://local')
      if (url.pathname !== BASE && !url.pathname.startsWith(`${BASE}/`)) return notFound(res)
      let rest = url.pathname.slice(BASE.length) || '/'
      try {
        try {
          rest = decodeURIComponent(rest) || '/'
        } catch {
          throw httpError(400, 'URL 编码不正确')
        }
        if (rest === '/api/state') return sendJson(res, 200, await currentView(url.searchParams))

        // One-click export: a zip a recipient can unzip and add as a local plugin.
        if (rest === '/api/export') {
          if (req.method !== 'GET' && req.method !== 'HEAD') return notFound(res)
          const version = await bundleVersion(ROOT)
          const archive = await exportPluginZip(ROOT, version)
          await appendHistory({ action: 'export', version, bytes: archive.length })
          res.writeHead(200, {
            'content-type': 'application/zip',
            'content-length': archive.length,
            'cache-control': 'no-store',
            'content-disposition': `attachment; filename="dsh-skills-manager-${version}.zip"`,
          })
          if (req.method === 'HEAD') return res.end()
          return res.end(archive)
        }

        // 这个会话实际用到的（受管的）技能：turn 可选，用于"每轮对话之后"的展示
        if (rest === '/api/usage') {
          const sessionId = url.searchParams.get('sessionId') ?? ''
          const turnRaw = url.searchParams.get('turn')
          const turn = turnRaw === null || turnRaw === '' ? undefined : Number.parseInt(turnRaw, 10)
          const { discovered } = await loadManaged(await projectCwds(ctx))
          const managed = new Set(discovered.skills.map((skill) => skill.name))
          const usage = usageFor(sessionId, Number.isFinite(turn) ? { turn } : {})
          // 每轮的名单也一并给出，方便核对"每轮之后"的展示是否正确
          const turns = {}
          for (const [eventTurn, names] of Object.entries(usage.turns)) {
            const kept = names.filter((name) => managed.has(name))
            if (kept.length > 0) turns[eventTurn] = kept
          }
          return sendJson(res, 200, {
            ok: true,
            turn: Number.isFinite(turn) ? turn : null,
            names: usage.names.filter((name) => managed.has(name)),
            counts: usage.counts.filter((entry) => managed.has(entry.name)),
            turns,
          })
        }

        // 本机其他 agent 目录里的技能：只读扫描，导入时复制到托管目录。
        if (rest === '/api/local/scan') {
          const scanned = await scanExternal()
          const { discovered } = await loadManaged(await projectCwds(ctx))
          const registry = await readRegistry()
          const imported = new Set(Object.values(registry.skills).map((entry) => entry.name))
          const known = new Map(discovered.skills.map((skill) => [skill.name, skill.source]))
          return sendJson(res, 200, {
            ok: true,
            sources: scanned.sources,
            problems: scanned.problems,
            scannedAt: scanned.scannedAt,
            skills: scanned.skills.map((skill) => ({
              sourceId: skill.sourceId,
              label: skill.label,
              slug: skill.slug,
              name: skill.name,
              description: skill.description,
              invocable: skill.invocable,
              path: skill.path,
              flat: skill.flat,
              alsoIn: skill.alsoIn,
              existing: imported.has(skill.name) ? 'imported' : (known.get(skill.name) ?? null),
            })),
          })
        }

        if (rest === '/api/local/import' && isPost(req)) {
          const body = await readJson(req)
          const picks = Array.isArray(body.picks)
            ? body.picks.filter((pick) => pick !== null && typeof pick === 'object' && typeof pick.source === 'string' && typeof pick.slug === 'string')
            : []
          if (picks.length === 0) throw httpError(400, '没有选中要导入的技能')
          // The scan is read-only; keep the exclusive lock for the copy phase
          // so a slow filesystem does not block tree toggles for long.
          const scanned = await scanExternal({ force: true })
          const byKey = new Map(scanned.skills.map((skill) => [`${skill.sourceId}:${skill.slug}`, skill]))
          const outcome = await exclusive(async () => {
            const { tree, discovered } = await loadManaged(await projectCwds(ctx))
            const registry = await readRegistry()
            const existing = new Set([
              ...discovered.skills.map((skill) => skill.name),
              ...Object.values(registry.skills).map((entry) => entry.name),
            ])
            const groupId = ensureLocalImportGroup(tree)
            const imported = []
            const skipped = []
            for (const pick of picks) {
              const skill = byKey.get(`${pick.source}:${pick.slug}`)
              if (skill === undefined) {
                skipped.push({ source: pick.source, slug: pick.slug, error: '扫描结果里没有这个技能' })
                continue
              }
              if (existing.has(skill.name)) {
                skipped.push({ source: pick.source, slug: pick.slug, name: skill.name, error: '已有同名技能' })
                continue
              }
              try {
                const entry = await importLocalSkill(skill)
                registry.skills[entry.slug] = entry
                tree.skills[entry.name] = { name: entry.name, groupId, source: 'managed', adopted: true, enabled: null, auto: null, scope: null }
                existing.add(entry.name)
                imported.push({ slug: entry.slug, name: entry.name, source: entry.source })
              } catch (error) {
                skipped.push({ source: pick.source, slug: pick.slug, name: skill.name, error: message(error) })
              }
            }
            if (imported.length > 0) {
              await writeRegistry(registry)
              await writeTree(tree)
            }
            await appendHistory({ action: 'local-import', imported: imported.map((entry) => entry.slug), skipped: skipped.length })
            invalidateExternal()
            refresh()
            return { imported, skipped }
          })
          return sendJson(res, 200, { ok: true, ...outcome, state: await currentView(url.searchParams) })
        }

        // 已导入技能与来源的内容哈希比对；更新前先备份。
        if (rest === '/api/updates/check' && isPost(req)) {
          const checked = await exclusive(async () => await checkUpdates())
          updatesTouched = true
          updatesDoc = checked
          await appendHistory({ action: 'updates-check', ...updateCounts(checked) })
          return sendJson(res, 200, {
            ok: true,
            updates: publicUpdates(checked),
            counts: updateCounts(checked),
            state: await currentView(url.searchParams),
          })
        }

        if (rest === '/api/updates/apply' && isPost(req)) {
          const body = await readJson(req)
          if (!Array.isArray(body.slugs)) throw httpError(400, '需要 slugs 数组')
          const slugs = body.slugs.filter((slug) => typeof slug === 'string' && slug !== '')
          const result = await exclusive(async () => await applyUpdates(slugs))
          updatesTouched = true
          updatesDoc = result.updates
          invalidateExternal()
          await appendHistory({ action: 'updates-apply', updated: result.updated.map((entry) => entry.slug), failed: result.failed })
          refresh()
          return sendJson(res, 200, {
            ok: true,
            updated: result.updated,
            failed: result.failed,
            updates: publicUpdates(result.updates),
            state: await currentView(url.searchParams),
          })
        }

        // 第三方技能（skills.sh / GitHub 仓库）
        if (rest === '/api/registry/popular') {
          return sendJson(res, 200, { ok: true, ...(await popularSkills()) })
        }

        if (rest === '/api/registry/scan') {
          const reference = parseReference(url.searchParams.get('ref') ?? '')
          if (reference.error !== undefined) throw httpError(400, reference.error)
          const scanned = await scanRepository(reference, { signal: requestSignal() })
          return sendJson(res, 200, {
            ok: true,
            source: scanned.source,
            skills: scanned.skills.map((skill) => ({
              slug: skill.slug, name: skill.name, description: skill.description,
              invocable: skill.invocable, files: skill.files,
            })),
            skipped: scanned.skipped,
          })
        }

        if (rest === '/api/registry/install' && isPost(req)) {
          const body = await readJson(req)
          const reference = parseReference(body.ref)
          if (reference.error !== undefined) throw httpError(400, reference.error)
          const wanted = Array.isArray(body.slugs) && body.slugs.length > 0 ? new Set(body.slugs) : undefined
          // Download and parse outside the mutation lock; only the local writes
          // need to be exclusive.
          const scanned = await scanRepository(reference, { signal: requestSignal() })
          const chosen = scanned.skills.filter((skill) => wanted === undefined || wanted.has(skill.slug))
          if (chosen.length === 0) throw httpError(400, '没有选中可安装的技能')
          const outcome = await exclusive(async () => {
            const registry = await readRegistry()
            const { tree, discovered } = await loadManaged(await projectCwds(ctx))
            const existing = new Set([
              ...discovered.skills.map((skill) => skill.name),
              ...Object.values(registry.skills).map((entry) => entry.name),
            ])
            const groupId = ensureRegistryGroup(tree, scanned.source)
            const installed = []
            const skipped = [...scanned.skipped]
            for (const skill of chosen) {
              // Never replace a folder this manager already publishes (including
              // a local import): that would lose its origin and its switches.
              if (existing.has(skill.name)) {
                skipped.push({ slug: skill.slug, name: skill.name, error: '已有同名技能' })
                continue
              }
              try {
                // The managed folder is the skill's own name, the standard
                // layout, even when the repository folder is named differently.
                const entry = await installSkill({ ...skill, slug: skill.name }, scanned.source, {
                  kind: 'repo',
                  owner: scanned.owner,
                  repo: scanned.repo,
                  directory: skill.directory,
                })
                registry.skills[entry.slug] = entry
                tree.skills[entry.name] = { name: entry.name, groupId, enabled: null, auto: false, scope: null }
                existing.add(entry.name)
                installed.push(entry)
              } catch (error) {
                skipped.push({ slug: skill.slug, name: skill.name, error: message(error) })
              }
            }
            if (installed.length > 0) {
              await writeRegistry(registry)
              await writeTree(tree)
            }
            await appendHistory({ action: 'registry-install', source: scanned.source, installed: installed.map((entry) => entry.slug), skipped: skipped.length })
            if (installed.length > 0) {
              invalidateExternal()
              refresh()
            }
            return { installed, skipped }
          })
          return sendJson(res, 200, {
            ok: true,
            installed: outcome.installed.map((entry) => ({ slug: entry.slug, name: entry.name })),
            skipped: outcome.skipped,
            state: await currentView(url.searchParams),
          })
        }

        if (rest === '/api/registry/remove' && isPost(req)) {
          const body = await readJson(req)
          const slug = typeof body.slug === 'string' ? body.slug.trim() : ''
          if (slug === '') throw httpError(400, '需要技能名')
          const outcome = await exclusive(async () => {
            await updatesReady
            const registry = await readRegistry()
            const entry = registry.skills[slug]
            if (entry === undefined) throw httpError(404, '没有这个已导入技能')
            const backup = await backupSkill(slug)
            await removeInstalledSkill(slug)
            delete registry.skills[slug]
            await writeRegistry(registry)
            const updates = await readUpdates()
            if (updates.entries?.[slug] !== undefined) {
              delete updates.entries[slug]
              await writeUpdates(updates)
              updatesTouched = true
              updatesDoc = updates
            }
            const { tree } = await loadManaged(await projectCwds(ctx))
            delete tree.skills[entry.name]
            pruneRegistryGroups(tree, entry.source)
            await writeTree(tree)
            await appendHistory({ action: 'registry-remove', installed: [slug], backup })
            invalidateExternal()
            refresh()
            return { backup }
          })
          return sendJson(res, 200, { ok: true, backup: outcome.backup, state: await currentView(url.searchParams) })
        }

        if (rest === '/api/group' && isPost(req)) {
          const body = await readJson(req)
          return await mutateView(res, url.searchParams, async () => {
            const { tree } = await loadManaged(await projectCwds(ctx))
            const result = mutateGroup(tree, body)
            if (result.error !== undefined) throw httpError(400, result.error)
            await writeTree(tree)
            await appendHistory({ action: 'group', op: body.action, id: result.id, name: body.name })
            refresh()
          })
        }

        if (rest === '/api/set' && isPost(req)) {
          const body = await readJson(req)
          return await mutateView(res, url.searchParams, async () => {
            const { tree, discovered } = await loadManaged(await projectCwds(ctx))
            // Workspace skills are file-controlled: flip the instruction file
            // and leave the tree alone. auto/scope have no meaning for them.
            if (typeof body.target === 'string' && body.target.startsWith('skill:')) {
              const name = body.target.slice('skill:'.length)
              const projectSkill = discovered.skills.find((skill) => skill.name === name && skill.fileSwitch === true)
              if (projectSkill !== undefined) {
                if (body.auto !== undefined || body.scope !== undefined) {
                  throw httpError(400, '工作区技能只能用启用/停用（文件开关），默认带入和工作区对它不生效')
                }
                if (typeof body.enabled !== 'boolean') throw httpError(400, 'a boolean enabled is required')
                await setSkillFileEnabled(projectSkill.directory, body.enabled)
                await appendHistory({ action: 'project-skill', target: body.target, enabled: body.enabled })
                refresh()
                return
              }
            }
            const result = mutateSet(tree, body)
            if (result.error !== undefined) throw httpError(400, result.error)
            await writeTree(tree)
            await appendHistory({ action: 'set', target: body.target, enabled: body.enabled, auto: body.auto, scope: body.scope })
            refresh()
          })
        }

        if (rest === '/api/move' && isPost(req)) {
          const body = await readJson(req)
          return await mutateView(res, url.searchParams, async () => {
            const { tree } = await loadManaged(await projectCwds(ctx))
            const result = moveNodes(tree, {
              groupIds: Array.isArray(body.groups) ? body.groups.filter((id) => typeof id === 'string') : [],
              skillNames: Array.isArray(body.skills) ? body.skills.filter((name) => typeof name === 'string') : [],
              targetId: typeof body.targetId === 'string' && body.targetId !== '' ? body.targetId : null,
            })
            if (result.error !== undefined) throw httpError(400, result.error)
            await writeTree(tree)
            await appendHistory({ action: 'move', groups: body.groups, skills: body.skills, target: body.targetId ?? null })
            refresh()
            return { moved: result.moved }
          })
        }

        if (rest === '/api/bulk' && isPost(req)) {
          const body = await readJson(req)
          return await mutateView(res, url.searchParams, async () => {
            const { tree, discovered } = await loadManaged(await projectCwds(ctx))
            if ((body.enabled === true || body.enabled === false) && typeof body.groupId === 'string') {
              const fileSkills = discovered.skills.filter((skill) =>
                skill.fileSwitch === true && tree.skills[skill.name]?.groupId === body.groupId,
              )
              for (const skill of fileSkills) await setSkillFileEnabled(skill.directory, body.enabled)
              if (fileSkills.length > 0) {
                await appendHistory({ action: 'project-bulk', group: body.groupId, enabled: body.enabled, skills: fileSkills.length })
              }
            }
            const result = mutateBulk(tree, body)
            if (result.error !== undefined) throw httpError(400, result.error)
            await writeTree(tree)
            await appendHistory({ action: 'bulk', group: body.groupId, enabled: body.enabled, only: body.only })
            refresh()
          })
        }

        if (rest === '/api/session' && isPost(req)) {
          const body = await readJson(req)
          const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
          if (sessionId === '' || sessionId.length > 200) throw httpError(400, 'a valid sessionId is required')
          await exclusive(async () => {
            const sessions = await readSessions()
            if (body.mode === 'custom' && Array.isArray(body.skills)) {
              sessions[sessionId] = { mode: 'custom', skills: [...new Set(body.skills.filter((item) => typeof item === 'string'))] }
            } else {
              sessions[sessionId] = { mode: 'auto' }
            }
            await writeSessions(sessions)
            refresh()
          })
          // Answer for the conversation that changed, so the picker re-renders
          // from the selection it just made.
          return sendJson(res, 200, { ok: true, state: await currentView(new URLSearchParams({ sessionId })) })
        }

        if (req.method !== 'GET' && req.method !== 'HEAD') return notFound(res)
        if (rest.startsWith('/api/')) return notFound(res)
        const file = staticFile(rest === '/' ? 'index.html' : rest.slice(1))
        if (file === undefined) return notFound(res)
        return await sendFile(req, res, file)
      } catch (error) {
        const status = typeof error === 'object' && error !== null && Number.isInteger(error.status) ? error.status : 500
        ctx.logger.warn(`skills-manager: ${req.method} ${rest} failed: ${message(error)}`)
        return sendJson(res, status, { ok: false, error: message(error) })
      }
    },
  }))

  ctx.logger.info(`skills-manager: managing skills under ${paths().dataDir}`)
}

/** Group create / rename / move / delete. */
function mutateGroup(tree, body) {
  const action = body?.action
  if (action === 'create') {
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (name === '') return { error: 'a group name is required' }
    const parentId = typeof body.parentId === 'string' && tree.groups[body.parentId] !== undefined ? body.parentId : null
    const id = newGroupId()
    tree.groups[id] = { id, name, parentId, order: nextOrder(tree, parentId), enabled: null, auto: null, scope: null }
    return { id }
  }
  const id = typeof body?.id === 'string' ? body.id : ''
  const group = tree.groups[id]
  if (group === undefined) return { error: 'unknown group' }
  if (action === 'rename') {
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    if (name === '') return { error: 'a group name is required' }
    group.name = name
    return { id }
  }
  if (action === 'move') {
    const parentId = typeof body.parentId === 'string' ? body.parentId : null
    if (parentId !== null && !legalParents(tree, id).some((candidate) => candidate.id === parentId)) {
      return { error: 'a group cannot move under itself or its descendants' }
    }
    group.parentId = parentId
    group.order = nextOrder(tree, parentId)
    return { id }
  }
  if (action === 'delete') {
    // Children are promoted to this node's parent; skills fall back to no group.
    for (const child of Object.values(tree.groups)) {
      if (child.parentId === id) child.parentId = group.parentId
    }
    for (const skill of Object.values(tree.skills)) {
      if (skill.groupId === id) skill.groupId = null
    }
    delete tree.groups[id]
    return { id }
  }
  return { error: `unknown action "${String(action)}"` }
}

/** Per-node overrides; null clears them so the node inherits again. */
function mutateSet(tree, body) {
  const target = typeof body?.target === 'string' ? body.target : ''
  const patch = {
    enabled: body?.enabled === true ? true : body?.enabled === false ? false : null,
    auto: body?.auto === true ? true : body?.auto === false ? false : null,
    scope: typeof body?.scope === 'string' && (body.scope === 'global' || body.scope.startsWith('workspace:')) ? body.scope : null,
  }
  if (target.startsWith('skill:')) {
    const name = target.slice('skill:'.length)
    const entry = tree.skills[name] ?? { name, groupId: null, enabled: null, auto: null, scope: null }
    if (body?.enabled !== undefined) entry.enabled = patch.enabled
    if (body?.auto !== undefined) entry.auto = patch.auto
    if (body?.scope !== undefined) entry.scope = patch.scope
    if (body?.groupId !== undefined) {
      // null ungroups a skill; any other value must name an existing group.
      if (body.groupId !== null && (typeof body.groupId !== 'string' || tree.groups[body.groupId] === undefined)) {
        return { error: 'unknown group' }
      }
      entry.groupId = typeof body.groupId === 'string' ? body.groupId : null
    }
    tree.skills[name] = entry
    return { target }
  }
  const group = tree.groups[target]
  if (group === undefined) return { error: 'unknown group' }
  if (body?.enabled !== undefined) group.enabled = patch.enabled
  if (body?.auto !== undefined) group.auto = patch.auto
  if (body?.scope !== undefined) group.scope = patch.scope
  if (body?.note !== undefined) {
    group.note = typeof body.note === 'string' && body.note.trim() !== '' ? body.note.trim() : null
  }
  return { target }
}

/** Batch: enable or disable a subtree, or keep exactly one skill enabled there. */
function mutateBulk(tree, body) {
  const groupId = typeof body?.groupId === 'string' ? body.groupId : ''
  if (tree.groups[groupId] === undefined) return { error: 'unknown group' }
  const subtree = new Set([groupId])
  let grew = true
  while (grew) {
    grew = false
    for (const group of Object.values(tree.groups)) {
      if (group.parentId !== null && subtree.has(group.parentId) && !subtree.has(group.id)) {
        subtree.add(group.id)
        grew = true
      }
    }
  }
  const members = Object.values(tree.skills).filter((skill) => skill.groupId !== null && subtree.has(skill.groupId))
  if (typeof body.only === 'string') {
    const survivor = members.find((skill) => skill.name === body.only)
    if (survivor === undefined) return { error: 'that skill is not in this group' }
    for (const skill of members) skill.enabled = skill.name === body.only
    // The group itself must not stay disabled, or the survivor could not publish.
    for (const id of subtree) tree.groups[id].enabled = null
    tree.groups[groupId].enabled = true
    return { groupId, kept: body.only }
  }
  const enabled = body?.enabled === true
  // Turning a subtree on clears inherited "off" markers on the way down.
  if (enabled) for (const id of subtree) if (tree.groups[id].enabled === false) tree.groups[id].enabled = null
  tree.groups[groupId].enabled = enabled
  for (const skill of members) skill.enabled = null
  return { groupId, enabled }
}

/** Root group for skills copied out of another agent's directory. */
function ensureLocalImportGroup(tree) {
  const existing = Object.values(tree.groups).find((group) => group.parentId === null && group.name === '本机导入')
  if (existing !== undefined) return existing.id
  const id = newGroupId()
  tree.groups[id] = {
    id,
    name: '本机导入',
    parentId: null,
    order: nextOrder(tree, null),
    note: '从本机其他 agent（CC Switch、Claude Code、Codex 等）目录复制进来的技能；原目录没有被移动。',
    enabled: null,
    auto: null,
    scope: null,
  }
  return id
}

/** Root group for web-installed skills: `skills.sh` → one child per repository. */
function ensureRegistryGroup(tree, source) {
  let root = Object.values(tree.groups).find((group) => group.parentId === null && group.name === 'skills.sh')
  if (root === undefined) {
    const id = newGroupId()
    tree.groups[id] = {
      id,
      name: 'skills.sh',
      parentId: null,
      order: nextOrder(tree, null),
      note: '从 skills.sh / GitHub 仓库引入的第三方技能',
      enabled: null,
      auto: false,
      scope: null,
    }
    root = tree.groups[id]
  }
  let child = Object.values(tree.groups).find((group) => group.parentId === root.id && group.name === source)
  if (child === undefined) {
    const id = newGroupId()
    tree.groups[id] = {
      id,
      name: source,
      parentId: root.id,
      order: nextOrder(tree, root.id),
      note: `skills.sh 来源：${source}`,
      enabled: null,
      auto: false,
      scope: null,
    }
    child = tree.groups[id]
  }
  return child.id
}

/** Drop the repository group (and the skills.sh root) once nothing is left in it. */
function pruneRegistryGroups(tree, source) {
  const root = Object.values(tree.groups).find((group) => group.parentId === null && group.name === 'skills.sh')
  if (root === undefined) return
  const child = Object.values(tree.groups).find((group) => group.parentId === root.id && group.name === source)
  if (child !== undefined) {
    const used = Object.values(tree.skills).some((skill) => skill.groupId === child.id)
    const hasChildren = Object.values(tree.groups).some((group) => group.parentId === child.id)
    if (!used && !hasChildren) delete tree.groups[child.id]
  }
  if (!Object.values(tree.groups).some((group) => group.parentId === root.id)) delete tree.groups[root.id]
}

/** The document the page and the client read. */
function buildState(input) {
  const { tree, discovered, sessions, registry, sessionId, cwd, updates } = input
  const membersByGroup = new Map()
  for (const skill of discovered.skills) {
    const entry = tree.skills[skill.name]
    if (entry === undefined || entry.groupId === null) continue
    const list = membersByGroup.get(entry.groupId) ?? []
    list.push({ skill, entry })
    membersByGroup.set(entry.groupId, list)
  }
  const groups = Object.values(tree.groups).map((group) => {
    const flags = groupFlags(tree, group.id)
    const members = (membersByGroup.get(group.id) ?? []).map(({ entry }) => entry)
    return {
      id: group.id,
      name: group.name,
      parentId: group.parentId,
      order: group.order,
      description: group.note ?? null,
      enabled: flags.enabled,
      auto: flags.auto,
      scope: flags.scope,
      enabledExplicit: group.enabled,
      autoExplicit: group.auto,
      scopeExplicit: group.scope,
      skillCount: members.length,
      enabledSkillCount: (membersByGroup.get(group.id) ?? []).filter(({ skill }) =>
        skill.fileSwitch === true ? skill.fileDisabled !== true : skillFlags(tree, skill.name).enabled,
      ).length,
    }
  }).sort(byOrder)

  const skills = discovered.skills.map((skill) => {
    const entry = tree.skills[skill.name]
    const flags = skillFlags(tree, skill.name)
    // Project skills are published by DSH's own preset-level provider; the
    // manager switches them by renaming their file, so the file is the truth.
    const fileControlled = skill.fileSwitch === true
    return {
      name: skill.name,
      groupId: entry?.groupId ?? null,
      source: skill.source,
      description: skill.description,
      invocable: skill.invocable,
      control: fileControlled ? 'file' : 'tree',
      // The file remains the global on/off switch; default-inclusion and the
      // conversation selection now work through the preset-scoped provider.
      enabled: fileControlled ? skill.fileDisabled !== true : flags.enabled,
      auto: flags.auto,
      scope: flags.scope,
      enabledExplicit: fileControlled ? skill.fileDisabled !== true : entry?.enabled ?? null,
      autoExplicit: entry?.auto ?? null,
      scopeExplicit: entry?.scope ?? null,
    }
  })

  const selection = sessionId === undefined ? undefined : sessions[sessionId]
  const effective = effectiveSkills({ tree, discovered: discovered.skills, cwd, selection })
  const roots = paths()
  const projectRoots = [...new Set(discovered.skills
    .filter((skill) => typeof skill.source === 'string' && skill.source.startsWith('project-'))
    .map((skill) => skill.root)
    .filter((root) => typeof root === 'string'))]
  const updateView = publicUpdates(updates)

  return {
    ok: true,
    // The .NET installer's own directory is deliberately not listed: its skills
    // are published by this manager, but the page owns only the managed store.
    roots: { managed: roots.managedSkillsDir, workspaces: projectRoots },
    groups,
    skills,
    session: {
      id: sessionId ?? null,
      mode: selection === undefined || selection.mode === 'auto' ? 'auto' : 'custom',
      picked: selection !== undefined && selection.mode === 'custom' ? selection.skills.length : 0,
      effective,
    },
    summary: {
      groups: groups.length,
      skills: skills.length,
      enabledSkills: skills.filter((skill) => skill.enabled).length,
      effectiveSkills: effective.length,
    },
    problems: discovered.problems,
    paths: { backups: roots.backupsDir, managed: roots.managedSkillsDir },
    // 已导入的技能：来源、能否更新、以及更新检查的结果。
    registry: {
      skills: Object.values(registry?.skills ?? {})
        .sort((left, right) => left.slug.localeCompare(right.slug))
        .map((entry) => ({ ...entry, update: updateView.entries[entry.slug] ?? null })),
    },
    updates: updateView,
  }
}

/** Strip internal details from the update document before it reaches the page. */
function publicUpdates(document) {
  const entries = {}
  for (const [slug, entry] of Object.entries(document?.entries ?? {})) {
    entries[slug] = {
      status: entry.status,
      checkedAt: entry.checkedAt ?? '',
      error: entry.error,
    }
  }
  return {
    checkedAt: document?.checkedAt ?? null,
    entries,
    counts: updateCounts(document),
  }
}

function isPost(req) {
  return req.method === 'POST'
}

/**
 * Read the skill name out of a `skill` tool call's raw JSON arguments.
 * @param raw - the arguments string exactly as the model produced it.
 * @returns The skill name, or undefined when the payload is not usable.
 */
function skillNameFromArguments(raw) {
  if (typeof raw !== 'string' || raw === '') return undefined
  try {
    const parsed = JSON.parse(raw)
    const name = parsed?.name
    return typeof name === 'string' && name !== '' ? name : undefined
  } catch {
    return undefined
  }
}

/**
 * Working directories whose project skill roots the page should manage: the
 * session's own directory, every live session directory, and every registered
 * workspace. The provider itself only ever shadows the `cwd` the registry
 * hands it, so this broader set only widens what the page can list and edit.
 * @param ctx - plugin context.
 * @param extra - an explicit directory to include first.
 */
async function projectCwds(ctx, extra) {
  const list = []
  if (typeof extra === 'string' && extra !== '') list.push(extra)
  try {
    const store = ctx.get('sessions')
    for (const session of store?.list?.() ?? []) {
      const cwd = session?.header?.cwd
      if (typeof cwd === 'string' && cwd !== '') list.push(cwd)
    }
  } catch {
    // No session store in this composition; workspace paths still apply.
  }
  try {
    const registry = ctx.get('workspaceRegistry')
    for (const workspace of registry?.list?.() ?? []) {
      if (typeof workspace?.path === 'string' && workspace.path !== '') list.push(workspace.path)
    }
  } catch {
    // Workspace registry is optional; live session cwds still apply.
  }
  return [...new Set(list)].slice(0, 24)
}

/**
 * The working directory of one conversation, when the session services are
 * reachable. Workspace-scoped groups need it; without it only global groups
 * count, which is the safe default.
 */
function sessionWorkingDirectory(ctx, sessionId) {
  if (typeof sessionId !== 'string' || sessionId === '') return undefined
  for (const key of ['sessions', 'sessionRegistry', 'sessionStore']) {
    try {
      const service = ctx.get(key)
      const session = service?.get?.(sessionId)
      const cwd = session?.header?.cwd ?? session?.cwd
      if (typeof cwd === 'string' && cwd !== '') return cwd
    } catch {
      // Try the next service key.
    }
  }
  return undefined
}

function staticFile(relative) {
  if (relative.split('/').some((part) => part === '' || part.startsWith('.') || part.includes('\\'))) return undefined
  const target = normalize(join(STATIC, relative))
  if (!target.startsWith(`${normalize(STATIC)}${sep}`)) return undefined
  if (MIME[extname(target).toLowerCase()] === undefined) return undefined
  return target
}

async function sendFile(req, res, file) {
  let body
  try {
    body = await readFile(file)
  } catch {
    return notFound(res)
  }
  res.writeHead(200, {
    'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'content-length': body.length,
    'cache-control': 'no-store',
  })
  if (req.method === 'HEAD') return res.end()
  res.end(body)
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

function notFound(res) {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
  res.end('not found')
}

function readJson(req, limit = 256 * 1024) {
  return new Promise((resolve, reject) => {
    if (req.method !== 'POST') return reject(httpError(405, 'method not allowed'))
    const origin = req.headers.origin
    if (origin !== undefined && origin.replace(/^https?:\/\//, '') !== req.headers.host) {
      return reject(httpError(403, 'cross-origin request rejected'))
    }
    let size = 0
    let settled = false
    const chunks = []
    const done = (error, value) => {
      if (settled) return
      settled = true
      if (error !== undefined) reject(error)
      else resolve(value)
    }
    req.on('data', (chunk) => {
      if (settled) return
      size += chunk.length
      if (size > limit) {
        // Answer instead of destroying the socket: the caller's promise must
        // settle, and the remaining bytes still need to be drained.
        done(httpError(413, '请求体过大'))
        req.resume()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (text === '') return done(undefined, {})
      try {
        done(undefined, JSON.parse(text))
      } catch {
        done(httpError(400, 'request body is not valid JSON'))
      }
    })
    req.on('error', (error) => done(error))
  })
}

function httpError(status, text) {
  const error = new Error(text)
  error.status = status
  return error
}

/** A bounded signal for one network read; undefined when the runtime lacks it. */
function requestSignal(milliseconds = 60_000) {
  try {
    return AbortSignal.timeout(milliseconds)
  } catch {
    return undefined
  }
}

function message(error) {
  return error instanceof Error ? error.message : String(error)
}
