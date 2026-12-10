import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { maxExportBytes } from '../panel-service/protocol.js'

function detail (file) {
  if (!file || typeof file !== 'object') return {}
  return { ...file, ...file.data }
}

export function privateFile (event) {
  if (event.isGroup || event.message_type === 'group' || event.isPrivate === false ||
      (event.group_id && !event.isPrivate && event.message_type !== 'private')) return
  const segments = Array.isArray(event.message) ? event.message : []
  const segment = detail(segments.find(item => item?.type === 'file'))
  const file = detail(event.file)
  if (!Object.keys(segment).length && !Object.keys(file).length) return
  return {
    name: file.name || segment.name || file.file_name || segment.file_name || segment.file || file.file,
    id: file.fid || segment.fid || file.file_id || segment.file_id || segment.id || file.id,
    hash: segment.file_hash || file.file_hash,
    size: file.size ?? segment.size ?? file.file_size ?? segment.file_size,
    url: file.url || segment.url
  }
}

function tooLarge (size) {
  if (Number(size) > maxExportBytes) throw Object.assign(new Error('file_size'), { code: 'file_size' })
}

async function collect (stream) {
  let size = 0
  const chunks = []
  for await (const chunk of stream) {
    size += chunk.length
    tooLarge(size)
    chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks, size).toString('utf8')
}

async function httpFile (value, signal) {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('file_url')
  const response = await fetch(url, { redirect: 'error', signal })
  try {
    if (!response.ok || !response.body) throw new Error('file_http')
    tooLarge(response.headers.get('content-length'))
    return await collect(response.body)
  } finally {
    if (response.body && !response.body.locked) await response.body.cancel().catch(() => {})
  }
}

async function localFile (path, signal) {
  if (!isAbsolute(path) || /^[\\/]{2}/.test(path)) throw new Error('file_path')
  const metadata = await lstat(path)
  if (!metadata.isFile()) throw new Error('file_path')
  tooLarge(metadata.size)
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0))
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.ino !== metadata.ino || info.dev !== metadata.dev) throw new Error('file_path')
    tooLarge(info.size)
    return await collect(handle.createReadStream({ autoClose: false, signal }))
  } finally {
    await handle.close()
  }
}

function timed (action, signal) {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    Promise.resolve().then(action).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

export async function readPrivateFile (event, file) {
  tooLarge(file.size)
  const signal = AbortSignal.timeout(10_000)
  const trySource = async action => {
    try {
      return await action()
    } catch (error) {
      if (error.code === 'file_size' || signal.aborted) throw error
    }
  }
  if (typeof file.url === 'string') {
    const raw = await trySource(() => httpFile(file.url, signal))
    if (raw !== undefined) return raw
  }
  if (typeof file.id !== 'string' && typeof file.id !== 'number') throw new Error('file_id')
  const options = { user_id: event.user_id, file_id: file.id, ...(file.hash ? { file_hash: file.hash } : {}) }
  const bot = event.bot
  const sources = []
  if (event.friend?.getFileUrl) sources.push({ get: () => event.friend.getFileUrl(file.id) })
  if (bot?.sendApi) {
    sources.push(
      { get: () => bot.sendApi('get_private_file_url', options) },
      { get: () => bot.sendApi('get_file', { file_id: file.id, file: file.id }), local: true }
    )
  }
  for (const { get, local } of sources) {
    const raw = await trySource(async () => {
      const result = await timed(get, signal)
      if (result?.status === 'failed' || (result?.retcode && result.retcode !== 0)) return
      const info = result?.data ?? result
      tooLarge(info?.size ?? info?.file_size)
      const url = typeof info === 'string' ? info : info?.url
      if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
        const content = await trySource(() => httpFile(url, signal))
        if (content !== undefined) return content
      }
      // A local filename is trusted only when supplied by the adapter's get_file API.
      const path = info?.path || info?.file || (local && typeof info === 'string' ? info : undefined)
      if (local && typeof path === 'string') return localFile(path, signal)
    })
    if (raw !== undefined) return raw
  }
  throw new Error('file_download')
}
