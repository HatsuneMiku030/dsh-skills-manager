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

import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const DATA_DIRECTORY = 'skills-manager'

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
    // Where the .NET installer writes; managed as the "dotnet" source.
    dotnetSkillsDir: join(home, 'dotnet-skills', 'skills'),
    treePath: join(dataDir, 'tree.json'),
    sessionsPath: join(dataDir, 'sessions.json'),
    historyPath: join(dataDir, 'history.jsonl'),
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
  await mkdir(dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await rename(temporary, file)
}

/** Append one mutation to the audit trail. */
export async function appendHistory(entry) {
  const file = paths().historyPath
  await mkdir(dirname(file), { recursive: true })
  await appendFile(file, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`, 'utf8')
}
