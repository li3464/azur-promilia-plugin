import { randomBytes } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'

const file = new URL('./.env', import.meta.url)
const keys = ['AZUR_PANEL_UPLOAD_SECRET', 'AZUR_PANEL_READ_TOKEN', 'AZUR_PANEL_PORT', 'AZUR_PANEL_DATA']

export async function initConfig () {
  const template = await readFile(new URL('./.env.example', import.meta.url), 'utf8')
  const content = template.replace(/^(AZUR_PANEL_(?:UPLOAD_SECRET|READ_TOKEN))=$/gm,
    (_, key) => key + '=' + randomBytes(32).toString('hex'))
  await writeFile(file, content, { flag: 'wx', mode: 0o600 }).catch(error => {
    if (error.code === 'EEXIST') throw new Error('panel-service/.env 已存在，原配置已保留。')
    throw error
  })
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
