/**
 * Model checks for the one-click export: a valid store-only zip with the
 * expected entry names and installation notes.
 *
 * Usage: node test/export.mjs
 */

import { fileURLToPath } from 'node:url'
import { bundleVersion, exportPluginZip } from '../bundle/lib/export.js'

let failures = 0
function check(condition, message) {
  if (condition) return
  failures += 1
  console.error('FAIL ' + message)
}

const version = await bundleVersion(new URL('../bundle/', import.meta.url))
const archive = await exportPluginZip(new URL('../bundle/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), version)

check(archive.length > 100_000, 'archive contains the bundle')
check(archive.readUInt32LE(0) === 0x04034b50, 'starts with a local file header')

// Walk the central directory to list names (its offset lives in the EOCD).
const names = []
let endOfCentral = archive.length - 22
while (endOfCentral >= 0 && archive.readUInt32LE(endOfCentral) !== 0x06054b50) endOfCentral -= 1
check(endOfCentral >= 0, 'end of central directory is present')
let cursor = archive.readUInt32LE(endOfCentral + 16)
while (cursor + 30 <= archive.length) {
  const signature = archive.readUInt32LE(cursor)
  if (signature !== 0x02014b50) break
  const nameLength = archive.readUInt16LE(cursor + 28)
  const extraLength = archive.readUInt16LE(cursor + 30)
  const commentLength = archive.readUInt16LE(cursor + 32)
  names.push(archive.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8'))
  cursor += 46 + nameLength + extraLength + commentLength
}

check(names.length > 15, 'central directory lists every file')
check(names.includes('dsh-skills-manager/package.json'), 'package manifest is present')
check(names.includes('dsh-skills-manager/index.js'), 'host half is present')
check(names.includes('dsh-skills-manager/client.js'), 'client half is present')
check(names.includes('dsh-skills-manager/ui/app.js'), 'manager page script is present')
check(names.includes('dsh-skills-manager/ui/vendor/anime.esm.min.js'), 'vendored animation library is present')
check(names.includes('dsh-skills-manager/locale/zh.json'), 'locale resources are present')
check(names.includes('dsh-skills-manager/INSTALL.zh.md'), 'installation notes are present')
check(!names.some((name) => name.includes('/test/')), 'tests are not exported')
check(!names.some((name) => name.includes('/docs/')), 'screenshots are not exported')
check(!names.some((name) => name.includes('/scripts/')), 'local scripts are not exported')

// The note should name the plugin and explain the local-install step.
const noteOffset = (() => {
  let position = 0
  while (position + 30 <= archive.length) {
    if (archive.readUInt32LE(position) !== 0x04034b50) break
    const nameLength = archive.readUInt16LE(position + 26)
    const size = archive.readUInt32LE(position + 18)
    const name = archive.subarray(position + 30, position + 30 + nameLength).toString('utf8')
    if (name === 'dsh-skills-manager/INSTALL.zh.md') return position + 30 + nameLength
    position += 30 + nameLength + size
  }
  return -1
})()
check(noteOffset > 0, 'note data is locatable')
if (noteOffset > 0) {
  const noteSize = (() => {
    let position = 0
    while (position + 30 <= archive.length) {
      if (archive.readUInt32LE(position) !== 0x04034b50) break
      const nameLength = archive.readUInt16LE(position + 26)
      const size = archive.readUInt32LE(position + 18)
      const name = archive.subarray(position + 30, position + 30 + nameLength).toString('utf8')
      if (name === 'dsh-skills-manager/INSTALL.zh.md') return size
      position += 30 + nameLength + size
    }
    return 0
  })()
  const note = archive.subarray(noteOffset, noteOffset + noteSize).toString('utf8')
  check(note.includes('添加插件'), 'note explains the Add plugin step')
  check(note.includes('dsh-skills-manager'), 'note names the plugin')
  check(note.includes('DeepSeek Harness'), 'note names the host')
}

if (failures > 0) {
  console.error(failures + ' check(s) failed')
  process.exit(1)
}
console.log('OK: export produces a valid zip with the bundle and an install note')
