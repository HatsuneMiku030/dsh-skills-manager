/**
 * Publishes managed skills to conversations, one conversation at a time.
 *
 * The registry hands a provider the viewing agent as `scope` and the working
 * directory as `cwd`, which is exactly what the tree needs: `scope` identifies
 * the conversation's own selection, `cwd` decides workspace-scoped groups.
 *
 * Project-level skills (`<projectRoot>/.agents/skills`, `.dsh/skills`) are NOT
 * published here: on the Web surface DSH's own filesystem provider lives in the
 * per-agent preset layer, which outranks this global provider, so a same-name
 * candidate of ours could never win. They are managed instead by renaming their
 * instruction file (see `roots.js`), which their provider stops parsing.
 *
 * @module dsh-skills-manager/provider
 */

import { parseDocument, readSkillBody } from './skills.js'
import { loadManaged } from './reconcile.js'
import { readSessions, effectiveSkills } from './tree.js'

/** Origin bucket reported for managed skills. */
export const SKILL_SOURCE = 'custom'
/** Precedence within the global layer: below project roots, above bundled roots. */
export const SKILL_RANK = 300

/** Read the Session id an agent scope belongs to. */
export function sessionIdOf(scope) {
  if (scope === null || typeof scope !== 'object') return undefined
  const direct = scope.id
  if (typeof direct === 'string' && direct !== '') return direct
  const nested = scope.session?.id
  return typeof nested === 'string' && nested !== '' ? nested : undefined
}

function isProject(skill) {
  return typeof skill.source === 'string' && skill.source.startsWith('project-')
}

/** Publishes the managed skills that the tree and the conversation select. */
export class ManagedSkillsProvider {
  /** @param ctx - plugin context. @param control - registration control. @param options - provider name and a generation signal. */
  constructor(ctx, control, options) {
    this.name = options.providerName
    this.ctx = ctx
    this.options = options
  }

  /** Advertised to the registry so it can short-circuit duplicate reads. */
  invalidate() {}

  /** The skill names visible to one viewer. */
  async visible(scope, cwd) {
    const [{ tree, discovered }, sessions] = await Promise.all([loadManaged(), readSessions()])
    const sessionId = sessionIdOf(scope)
    const selection = sessionId === undefined ? undefined : sessions[sessionId]
    const owned = discovered.skills.filter((skill) => !isProject(skill))
    const names = new Set(effectiveSkills({ tree, discovered: owned, cwd, selection }))
    return { names, discovered: owned }
  }

  /** List candidates for one viewer. */
  async list(options = {}) {
    const { names, discovered } = await this.visible(options.scope, options.cwd)
    if (names.size === 0) return []
    return discovered
      .filter((skill) => names.has(skill.name))
      .map((skill) => ({
        name: skill.name,
        description: skill.description,
        invocation: { modelInvocable: skill.invocable, userInvocable: skill.invocable },
        provider: this.name,
        source: SKILL_SOURCE,
        rank: SKILL_RANK,
        locator: skill.directory,
        resourceBase: { kind: 'directory', path: skill.directory },
        path: `${skill.directory}/SKILL.md`,
      }))
  }

  /** Load one body for one viewer. */
  async get(candidate, options = {}) {
    const { names, discovered } = await this.visible(options.scope, options.cwd)
    const name = candidate?.name
    if (typeof name !== 'string' || !names.has(name)) return undefined
    const skill = discovered.find((entry) => entry.name === name)
    if (skill === undefined) return undefined
    let raw
    try {
      raw = await readSkillBody(skill.directory)
    } catch {
      return undefined
    }
    const parsed = parseDocument(raw)
    if ('error' in parsed) return undefined
    return {
      name: parsed.name,
      description: parsed.description,
      invocation: { modelInvocable: parsed.invocable, userInvocable: parsed.invocable },
      provider: this.name,
      source: SKILL_SOURCE,
      resourceBase: { kind: 'directory', path: skill.directory },
      path: `${skill.directory}/SKILL.md`,
      content: parsed.body,
    }
  }
}
