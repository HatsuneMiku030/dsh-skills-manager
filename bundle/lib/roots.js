/**
 * Workspace roots for the project-level skills DSH already discovers.
 *
 * DSH's own filesystem provider scans `<projectRoot>/.dsh/skills` and
 * `<projectRoot>/.agents/skills` for every conversation. Those skills bypass the
 * manager, so this plugin publishes its own candidates for the same names at a
 * lower rank: an enabled skill is published normally, a disabled one is published
 * with both invocation flags off, which wins the name and removes it from the
 * model catalog. The files never move.
 *
 * The project root is resolved exactly like the shipped provider resolves it: the
 * nearest ancestor holding `.git`, falling back to the working directory itself.
 *
 * @module dsh-skills-manager/roots
 */

import { access } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const ROOT_CACHE = new Map()

/** Group the project roots feed, and the note the page shows for it. */
export const PROJECT_GROUP = '工作区技能'
export const PROJECT_GROUP_NOTE = '来自各工作区的 .agents/skills 与 .dsh/skills。这类技能由 DSH 自带的项目级发现发布，所以开关是文件级的：停用会把 SKILL.md 改名为 SKILL.md.disabled，立刻从模型目录里消失；启用时改回来。默认带入/工作区不作用于这类技能，它只在所在工作区可见。'

/** Rank that lets a manager candidate win over the shipped project roots (100/200). */
export const PROJECT_RANK = 50

/**
 * The project root of a working directory, or undefined.
 * @param cwd - a conversation's working directory.
 */
export async function projectRootOf(cwd) {
  if (typeof cwd !== 'string' || cwd.trim() === '') return undefined
  const cached = ROOT_CACHE.get(cwd)
  if (cached !== undefined) return await cached
  const pending = resolveRoot(cwd)
  ROOT_CACHE.set(cwd, pending)
  return await pending
}

async function resolveRoot(cwd) {
  let directory = cwd
  for (;;) {
    try {
      await access(join(directory, '.git'))
      return directory
    } catch {
      const parent = dirname(directory)
      if (parent === directory) return cwd
      directory = parent
    }
  }
}

/**
 * The two project-level skill roots of one project, each with the manager
 * metadata a candidate needs.
 * @param root - the project root.
 */
export function projectSkillRoots(root) {
  return [
    { source: 'project-dsh', dir: join(root, '.dsh', 'skills'), group: PROJECT_GROUP, root, scope: `workspace:${root}`, rank: PROJECT_RANK, fileSwitch: true },
    { source: 'project-agents', dir: join(root, '.agents', 'skills'), group: PROJECT_GROUP, root, scope: `workspace:${root}`, rank: PROJECT_RANK, fileSwitch: true },
  ]
}

/**
 * Project skill roots for a set of working directories, deduplicated by project
 * root and bounded so one page open stays cheap.
 * @param cwds - working directories (workspaces, session cwds).
 */
export async function projectRootsFor(cwds) {
  const roots = []
  const seen = new Set()
  for (const cwd of Array.isArray(cwds) ? cwds : []) {
    if (typeof cwd !== 'string' || cwd.trim() === '') continue
    const root = await projectRootOf(cwd)
    if (root === undefined) continue
    const key = root.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    roots.push(root)
    if (roots.length >= 24) break
  }
  return roots.flatMap((root) => projectSkillRoots(root))
}
