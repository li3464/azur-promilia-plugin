import { readFile, stat } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { fromExport, maxExportBytes, panelUrl } from './protocol.js'

async function upload (file, base, token, qqSync) {
  let input
  try {
    input = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''))
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('导出文件不是有效 JSON，请重新导出。')
    throw error
  }
  const profile = fromExport(input)
  let response
  try {
    response = await fetch(new URL(qqSync ? '/v1/import' : '/v1/profiles/' + profile.uid, base), {
      method: qqSync ? 'POST' : 'PUT',
      redirect: 'error',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify(profile),
      signal: AbortSignal.timeout(10000)
    })
  } catch {
    throw new Error('无法连接星原面板服务，请检查地址和服务状态。')
  }
  if (response.status === 401) throw new Error('上传令牌无效或与导出文件的 UID 不匹配，请联系管理员。')
  if (!response.ok) throw new Error('面板服务拒绝了快照，请联系管理员。HTTP ' + response.status)
  console.log('已同步 ' + profile.characters.length + ' 名角色的快照')
}

function explain (error) {
  if (error.code === 'ENOENT') return '找不到导出文件，请核对路径或等待星图写入。'
  if (error.code === 'EACCES' || error.code === 'EPERM') return '无法读取导出文件，请检查文件权限。'
  return error.message
}

async function main () {
  const [file, ...options] = process.argv.slice(2)
  const mode = options.includes('--watch')
  if (!file || options.some(option => !['--watch', '--qq-sync', '--uid-sync'].includes(option)) ||
      (options.includes('--qq-sync') && options.includes('--uid-sync'))) {
    throw new Error('用法：node panel-service/sync.js <data.json> [--watch] [--qq-sync | --uid-sync]')
  }
  let base
  try {
    base = panelUrl(process.env.AZUR_PANEL_URL || 'http://127.0.0.1:3876')
  } catch {
    throw new Error('面板地址无效。请设置 AZUR_PANEL_URL 为 HTTPS 根地址或本机 HTTP 回环地址。')
  }
  const token = process.env.AZUR_PANEL_SYNC_TOKEN
  if (!token) throw new Error('请设置 AZUR_PANEL_SYNC_TOKEN。')
  const qqSync = options.includes('--qq-sync') || (!options.includes('--uid-sync') && token.startsWith('qq.'))
  let lastVersion
  let lastError
  do {
    try {
      const info = await stat(file)
      if (!info.isFile()) throw new Error('同步路径必须指向导出的 data.json 文件。')
      if (info.size > maxExportBytes) throw new Error('导出文件超过 20 MiB。')
      const version = info.mtimeMs + ':' + info.size
      if (version !== lastVersion) {
        await upload(file, base, token, qqSync)
        lastVersion = version
      }
      lastError = undefined
    } catch (error) {
      if (!mode) throw error
      const message = explain(error)
      if (message !== lastError) console.error(message)
      lastError = message
    }
    if (mode) await delay(5000)
  } while (mode)
}

main().catch(error => {
  console.error(explain(error))
  process.exitCode = 1
})
