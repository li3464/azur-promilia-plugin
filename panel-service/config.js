import { randomBytes } from 'node:crypto'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'

const file = new URL('./.env', import.meta.url)
const keys = ['AZUR_PANEL_UPLOAD_SECRET', 'AZUR_PANEL_READ_TOKEN', 'AZUR_PANEL_PORT', 'AZUR_PANEL_DATA', 'AZUR_PANEL_TICKET_TOKEN', 'AZUR_PANEL_PUBLIC_URL']

const secretKeys = keys.filter(key => /(?:SECRET|TOKEN)$/.test(key))

export async function initConfig () {
  const original = await readFile(file, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error
    return undefined
  })
  let content = original ?? await readFile(new URL('./.env.example', import.meta.url), 'utf8')
  for (const key of secretKeys) {
    const line = new RegExp('^' + key + '=(.*)$', 'm')
    const existing = line.exec(content)
    if (existing?.[1].trim()) continue
    const assignment = key + '=' + randomBytes(32).toString('hex')
    content = existing ? content.replace(line, assignment) : content.trimEnd() + '\n' + assignment + '\n'
  }
  if (content === original) return false
  if (original === undefined) await writeFile(file, content, { flag: 'wx', mode: 0o600 })
  else {
    const pending = new URL('./.env.' + randomBytes(8).toString('hex') + '.tmp', import.meta.url)
    try {
      await writeFile(pending, content, { flag: 'wx', mode: 0o600 })
      await rename(pending, file)
    } finally {
      await rm(pending, { force: true })
    }
  }
  return true
}

export async function loadConfig () {
  let content = ''
  try {
    content = await readFile(file, 'utf8')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const config = Object.fromEntries(content.split(/\r?\n/).flatMap(line => {
    const match = /^([A-Z_]+)=(.*)$/.exec(line.trim())
    return match && keys.includes(match[1]) ? [[match[1], match[2]]] : []
  }))
  for (const key of keys) config[key] = process.env[key] ?? config[key]
  return config
}
