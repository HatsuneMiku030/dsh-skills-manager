/**
 * Workspace skills, published from inside each agent preset's scope layer.
 *
 * DSH's own filesystem provider discovers `<projectRoot>/.agents/skills` and
 * `.dsh/skills` from the per-agent preset layer, which beats any global-layer
 * candidate. This provider is therefore registered through a scope tagged with
 * the preset's own scope key: inside that layer its candidates win by rank, so
 * the manager can hide a workspace skill in one conversation (publish a
 * candidate with both invocation flags off) without touching the file or the
 * shipped provider.
 *
 * @module dsh-skills-manager/preset-provider
 */

import { parseDocument, readSkillBody } from './skills.js'
import { loadManaged } from './reconcile.js'
import { readSessions, effectiveSkills } from './tree.js'
import { sessionIdOf } from './provider.js'
import { PROJECT_RANK } from './roots.js'

const HIDDEN = { modelInvocable: false, userInvocable: false }

function isProject(skill) {
  return typeof skill.source === 'string' && skill.source.startsWith('project-')
}

/** Publishes the workspace skills this conversation is allowed to see. */
export class WorkspaceSkillsProvider {
  /**
   * @param ctx - the preset-scoped context.
   * @param control - registration control for this layer.
   * @param options - provider name.
   */
  constructor(ctx, control, options) {
    this.name = options.providerName
    this.ctx = ctx
    this.control = control
  }

  /** Drop the registry's cached view of this layer. */
  invalidate() {}

  /** Project skills of the lookup cwd, and the names this conversation may see. */
  async visible(scope, cwd) {
    const cwds = typeof cwd === 'string' && cwd !== '' ? [cwd] : []
    const [{ tree, discovered }, sessions] = await Promise.all([loadManaged(cwds), readSessions()])
    const project = discovered.skills.filter((skill) => isProject(skill))
    const sessionId = sessionIdOf(scope)
    const selection = sessionId === undefined ? undefined : sessions[sessionId]
    const effective = new Set(effectiveSkills({ tree, discovered: project, cwd, selection }))
    return { project, effective }
  }

  /** One candidate per workspace skill: visible, or a hidden name reservation. */
  async list(options = {}) {
    const { project, effective } = await this.visible(options.scope, options.cwd)
    return project.map((skill) => {
      const visible = skill.fileDisabled !== true && effective.has(skill.name) && skill.invocable
      return {
        name: skill.name,
        description: skill.description,
        invocation: visible ? { modelInvocable: true, userInvocable: true } : HIDDEN,
        provider: this.name,
        source: skill.source,
        rank: PROJECT_RANK,
        locator: skill.directory,
        resourceBase: { kind: 'directory', path: skill.directory },
        path: `${skill.directory}/SKILL.md`,
      }
    })
  }

  /** Load one body for a conversation that may see it. */
  async get(candidate, options = {}) {
    const { project, effective } = await this.visible(options.scope, options.cwd)
    const name = candidate?.name
    if (typeof name !== 'string' || !effective.has(name)) return undefined
    const skill = project.find((entry) => entry.name === name)
    if (skill === undefined || skill.fileDisabled === true) return undefined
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
      invocation: parsed.invocable ? { modelInvocable: true, userInvocable: true } : HIDDEN,
      provider: this.name,
      source: skill.source,
      resourceBase: { kind: 'directory', path: skill.directory },
      path: `${skill.directory}/SKILL.md`,
      content: parsed.body,
    }
  }
}
