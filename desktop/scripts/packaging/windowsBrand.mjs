import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit'
import { APP_NAME } from './config.mjs'

const VERSION_LANG = { lang: 1033, codepage: 1200 }

function readResources(executable) {
  return NtExecutableResource.from(NtExecutable.from(readFileSync(executable), { ignoreCert: true })).entries
}

// Every icon frame must be byte-identical to the original ICO, so Explorer and the taskbar show the Starboat.
export function verifyWindowsBrand(executable, icon) {
  const expected = Data.IconFile.from(readFileSync(icon)).icons.map(item => item.data)
  const entries = readResources(executable)
  const groups = Resource.IconGroupEntry.fromEntries(entries)
  assert(groups.length && expected.length, 'Expected Electron icon group and Starboat ICO')
  for (const group of groups) {
    const frames = group.getIconItemsFromEntries(entries)
    assert.equal(frames.length, expected.length)
    for (const item of expected) {
      assert(frames.some(frame => Buffer.from(frame.bin).equals(Buffer.from(item.bin))),
        'Executable did not preserve the original Starboat PNG')
    }
  }
  return groups.length
}

export function applyWindowsBrand(executable, icon, version) {
  const image = NtExecutable.from(readFileSync(executable), { ignoreCert: true })
  const resources = NtExecutableResource.from(image)
  const icons = Data.IconFile.from(readFileSync(icon)).icons.map(item => item.data)
  const groups = Resource.IconGroupEntry.fromEntries(resources.entries)
  assert(groups.length && icons.length, 'Expected Electron icon group and Starboat ICO')
  for (const { id, lang } of groups) {
    Resource.IconGroupEntry.replaceIconsForResource(resources.entries, id, lang, icons)
  }
  for (const info of Resource.VersionInfo.fromEntries(resources.entries)) {
    info.setFileVersion(version)
    info.setProductVersion(version)
    info.setStringValues(VERSION_LANG, {
      FileDescription: 'Argo Super Agent', ProductName: APP_NAME,
      CompanyName: 'Future Fantasy', InternalName: APP_NAME, OriginalFilename: `${APP_NAME}.exe`,
    })
    // Electron's Squirrel installer marker does not apply to the Argo host.
    info.removeStringValue(VERSION_LANG, 'SquirrelAwareVersion')
    info.outputToResourceEntries(resources.entries)
  }
  resources.outputResource(image)
  writeFileSync(executable, Buffer.from(image.generate()))
  return { patched: true, iconGroups: verifyWindowsBrand(executable, icon) }
}
