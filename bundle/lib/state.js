/**
 * Paths and JSON documents owned by the skills manager.
 *
 * Everything lives under `<dsh home>/skills-manager`; the skills themselves live
 * in directories this plugin publishes itself, never in the shipped discovery
 * roots, because a skill in a standard root cannot be withheld from a
 * conversation.
 *
 * @module dsh-skills-manager/state
 */

import { appendFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const DATA_DIRECTORY = 'skills-manager'

/** One in-process write queue per file, so two mutations never share a temp file. */
const WRITE_QUEUES = new Map()

function dshHome() {
  const configured = process.env.DSH_HOME
  if (typeof configured === 'string' && configured !== '') return configured
  return join(homedir(), '.dsh')
}

/** Every path this plugin reads or writes. */
export function paths() {
  const home = dshHome()
  const dataDir = join(home, DATA_DIRECTORY)
  return {
    home,
    dataDir,
    // Native store for skills imported into the manager.
    managedSkillsDir: join(dataDir, 'skills'),
    // Copies taken before an update or a removal.
    backupsDir: join(dataDir, 'backups'),
    // Where the .NET installer writes; managed as the "dotnet" source.
    dotnetSkillsDir: join(home, 'dotnet-skills', 'skills'),
    treePath: join(dataDir, 'tree.json'),
    sessionsPath: join(dataDir, 'sessions.json'),
    historyPath: join(dataDir, 'history.jsonl'),
    updatesPath: join(dataDir, 'updates.json'),
  }
}

/** Read one JSON document. */
export async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return fallback
  }
}

/** Replace one JSON document atomically. */
export async function writeJson(file, value) {
  const previous = WRITE_QUEUES.get(file) ?? Promise.resolve()
  const next = previous.catch(() => {}).then(() => writeJsonNow(file, value))
  WRITE_QUEUES.set(file, next)
  try {
    await next
  } finally {
    if (WRITE_QUEUES.get(file) === next) WRITE_QUEUES.delete(file)
  }
}

async function writeJsonNow(file, value) {
  await mkdir(dirname(file), { recursive: true })
  const suffix = `${process.pid}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8) || '0'}`
  const temporary = `${file}.${suffix}.tmp`
  try {
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
    await rename(temporary, file)
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    throw error
  }
}

/** Append one mutation to the audit trail. */
export async function appendHistory(entry) {
  const file = paths().historyPath
  await mkdir(dirname(file), { recursive: true })
  await appendFile(file, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`, 'utf8')
}
