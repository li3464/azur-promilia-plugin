import { readFile, stat } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { fromExport } from './protocol.js'

const [file, mode] = process.argv.slice(2)
if (!file || (mode && mode !== '--watch')) throw new Error('用法：node panel-service/sync.js <data.json> [--watch]')
const base = new URL(process.env.AZUR_PANEL_URL || 'http://127.0.0.1:3876')
if (base.username || base.password || (base.protocol !== 'https:' &&
    !(base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)))) {
  throw new Error('远程同步必须使用 HTTPS')
}
const token = process.env.AZUR_PANEL_SYNC_TOKEN
if (!token) throw new Error('请设置 AZUR_PANEL_SYNC_TOKEN')
let lastVersion
do {
  try {
    const info = await stat(file)
    if (info.size > 20 * 1024 * 1024) throw new Error('导出文件超过 20 MiB')
    const version = info.mtimeMs + ':' + info.size
    if (version !== lastVersion) {
      const profile = fromExport(JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, '')))
      const url = new URL('/v1/profiles/' + profile.uid, base)
      const response = await fetch(url, {
        method: 'PUT',
        redirect: 'error',
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify(profile),
        signal: AbortSignal.timeout(10000)
      })
      if (!response.ok) throw new Error('同步失败，HTTP ' + response.status)
      console.log('已同步 ' + profile.characters.length + ' 名角色的快照')
      lastVersion = version
    }
  } catch (error) {
    if (!mode) throw error
    console.error(error.message)
  }
  if (mode) await delay(5000)
} while (mode)
