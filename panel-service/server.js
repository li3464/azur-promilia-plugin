import { createServer } from 'node:http'
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { initConfig, loadConfig } from './config.js'
import { importPage, importAsset } from './import-page.js'
import { fromExport, importProfile, maxExportBytes, validateProfile, validUid } from './protocol.js'

export function uidToken (secret, uid) {
  if (!validUid(uid) || !secret || secret.length < 32) throw new Error('UID 或上传密钥无效')
  return createHmac('sha256', secret).update('azur-panel:' + uid).digest('hex')
}

function sign (secret, input) {
  return createHmac('sha256', secret).update(input).digest('base64url')
}

function equal (left, right) {
  const a = Buffer.from(left || '')
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

function issueTicket (secret, qq, now) {
  const exp = Math.floor(now / 1000) + 1800
  const payload = Buffer.from(JSON.stringify({ qq, exp })).toString('base64url')
  return { ticket: payload + '.' + sign(secret, 'azur-ticket:' + payload), expiresAt: new Date(exp * 1000).toISOString() }
}

function ticketQQ (secret, ticket, now) {
  if (!secret || !/^[\w-]{1,160}\.[\w-]{43}$/.test(ticket || '')) return
  const [payload, signature] = ticket.split('.')
  if (!equal(signature, sign(secret, 'azur-ticket:' + payload))) return
  try {
    const { qq, exp } = JSON.parse(Buffer.from(payload, 'base64url'))
    if (validUid(qq) && Number.isInteger(exp) && exp * 1000 > now) return qq
  } catch {}
}

function personalToken (secret, qq) {
  return 'qq.' + qq + '.' + sign(secret, 'azur-panel-qq:' + qq)
}

async function readJson (req, limit) {
  const fail = (status, code) => Object.assign(new Error(code), { status, code })
  if (Number(req.headers['content-length']) > limit) throw fail(413, 'body_too_large')
  let bytes = 0
  const chunks = []
  // Do not destroy the request iterator on a size rejection before sending 413.
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length
    if (bytes > limit) throw fail(413, 'body_too_large')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, ''))
  } catch {
    throw fail(400, 'invalid_json')
  }
}

async function readRecord (path) {
  return JSON.parse(await readFile(path, 'utf8'))
}

async function optionalRecord (path) {
  return readRecord(path).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
}

async function writeRecord (path, value) {
  const pending = path + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(pending, JSON.stringify(value), { flag: 'wx', mode: 0o600 })
    await rename(pending, path)
  } finally {
    await rm(pending, { force: true })
  }
}

export function panelServer ({ directory, uploadSecret, readToken, ticketToken, now = Date.now }) {
  const secrets = [uploadSecret, readToken, ...(ticketToken ? [ticketToken] : [])]
  if (secrets.some(value => !value || value.length < 32) || new Set(secrets).size !== secrets.length) {
    throw new Error('请设置相互独立且至少 32 字符的面板服务密钥。')
  }
  let activeImports = 0
  // Serialize writes across snapshot and binding paths in this single service process.
  let pendingWrite = Promise.resolve()
  const serialize = action => {
    const result = pendingWrite.then(action)
    pendingWrite = result.catch(() => {})
    return result
  }
  const bindingDir = resolve(directory, 'bindings')
  const bindingPath = qq => resolve(bindingDir, qq + '.json')
  const profilePath = uid => resolve(directory, uid + '.json')
  return createServer({ requestTimeout: 30_000, headersTimeout: 10_000 }, async (req, res) => {
    const send = (status, body, close = false) => {
      res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        ...(close ? { connection: 'close' } : {})
      })
      res.end(JSON.stringify(body))
    }
    const bearer = /^Bearer ([^\s]+)$/.exec(req.headers.authorization || '')?.[1]
    try {
      if (req.method === 'GET' && (req.url === '/import' || req.url?.startsWith('/import?'))) {
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
          'referrer-policy': 'no-referrer',
          'x-content-type-options': 'nosniff',
          'cache-control': 'no-store'
        })
        return res.end(importPage)
      }
      const asset = req.method === 'GET' && importAsset(req.url)
      if (asset) {
        res.writeHead(200, { 'content-type': asset.type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
        return res.end(await readFile(asset.file))
      }

      if (req.url === '/v1/import-tickets') {
        if (req.method !== 'POST') return send(405, { error: 'method_not_allowed' })
        if (!ticketToken) return send(503, { error: 'import_not_configured' }, true)
        if (!equal(bearer, ticketToken)) return send(401, { error: 'unauthorized' }, true)
        const { qq } = (await readJson(req, 1024)) || {}
        if (!validUid(qq)) return send(400, { error: 'invalid_qq' })
        return send(200, { ...issueTicket(ticketToken, qq, now()), syncToken: personalToken(uploadSecret, qq) })
      }

      if (req.url === '/v1/import-session') {
        if (req.method !== 'POST') return send(405, { error: 'method_not_allowed' })
        const qq = ticketQQ(ticketToken, req.headers['x-azur-ticket'] || bearer, now())
        if (!qq) return send(401, { error: 'unauthorized' }, true)
        return send(200, { syncToken: personalToken(uploadSecret, qq) })
      }

      if (req.url === '/v1/import') {
        if (req.method !== 'POST') return send(405, { error: 'method_not_allowed' })
        const claimedQQ = /^qq\.([0-9]{1,24})\.[\w-]{43}$/.exec(bearer || '')?.[1]
        const qq = validUid(claimedQQ) && equal(bearer, personalToken(uploadSecret, claimedQQ))
          ? claimedQQ : ticketQQ(ticketToken, req.headers['x-azur-ticket'] || bearer, now())
        if (!qq) return send(401, { error: 'unauthorized' }, true)
        if (activeImports >= 4) return send(429, { error: 'busy' }, true)
        activeImports++
        try {
          const input = await readJson(req, maxExportBytes)
          let profile
          try {
            profile = input?.format === 'yoyo-data' ? fromExport(input) : importProfile(input)
          } catch {
            return send(400, { error: 'invalid_profile' })
          }
          const saved = await serialize(async () => {
            const previous = await optionalRecord(profilePath(profile.uid))
            if (previous && previous.importQQ !== qq) return false
            await mkdir(bindingDir, { recursive: true, mode: 0o700 })
            const binding = await optionalRecord(bindingPath(qq))
            const uids = [...new Set([...(binding?.uids || []), profile.uid])]
            if (uids.length > 64) return false
            await writeRecord(profilePath(profile.uid), { ...profile, importQQ: qq })
            await writeRecord(bindingPath(qq), {
              activeUid: profile.uid, uids, updatedAt: new Date(Math.max(now(), Date.parse(binding?.updatedAt || '') + 1 || 0)).toISOString()
            })
            return true
          })
          if (!saved) return send(409, { error: 'profile_conflict' })
          return send(200, {
            uid: profile.uid, saved: profile.characters.length,
            characters: profile.characters.map(row => row.name), observedAt: profile.observedAt
          })
        } finally {
          activeImports--
        }
      }

      const qq = /^\/v1\/bindings\/([0-9]{1,24})$/.exec(req.url)?.[1]
      if (validUid(qq)) {
        if (req.method !== 'GET') return send(405, { error: 'method_not_allowed' })
        if (!equal(bearer, readToken)) return send(401, { error: 'unauthorized' })
        return send(200, await readRecord(bindingPath(qq)))
      }

      const uid = /^\/v1\/profiles\/([0-9]{1,24})$/.exec(req.url)?.[1]
      if (!validUid(uid)) return send(404, { error: 'not_found' })
      if (!['GET', 'PUT', 'DELETE'].includes(req.method)) return send(405, { error: 'method_not_allowed' })
      const token = req.method === 'GET' ? readToken : uidToken(uploadSecret, uid)
      if (!equal(bearer, token)) return send(401, { error: 'unauthorized' }, true)
      const path = profilePath(uid)
      if (req.method === 'GET') {
        const { importQQ, ...profile } = await readRecord(path)
        return send(200, profile)
      }
      if (req.method === 'DELETE') {
        await serialize(() => rm(path, { force: true }))
        return send(200, { removed: true })
      }
      const input = await readJson(req, 262144)
      if (validUid(input?.uid) && input.uid !== uid) return send(400, { error: 'uid_mismatch' })
      let profile
      try {
        profile = validateProfile(input, uid)
      } catch {
        return send(400, { error: 'invalid_profile' })
      }
      await serialize(async () => {
        const previous = await optionalRecord(path)
        await mkdir(directory, { recursive: true })
        await writeRecord(path, { ...profile, ...(previous?.importQQ ? { importQQ: previous.importQQ } : {}) })
      })
      return send(200, { saved: profile.characters.length })
    } catch (error) {
      if (res.headersSent) return res.destroy()
      if (error.status) return send(error.status, { error: error.code }, error.status === 413)
      return send(error.code === 'ENOENT' ? 404 : 500, { error: error.code === 'ENOENT' ? 'not_found' : 'storage_error' })
    }
  })
}

async function main () {
  if (process.argv[2] === 'init') {
    const changed = await initConfig()
    console.log(changed ? '已补齐 panel-service/.env 的缺失密钥。' : '密钥已齐全，原配置已保留。')
    return
  }
  const { AZUR_PANEL_UPLOAD_SECRET, AZUR_PANEL_READ_TOKEN, AZUR_PANEL_PORT, AZUR_PANEL_DATA, AZUR_PANEL_TICKET_TOKEN } = await loadConfig()
  if (process.argv[2] === 'token') {
    console.log(uidToken(AZUR_PANEL_UPLOAD_SECRET, process.argv[3] || ''))
    return
  }
  if (process.argv[2]) throw new Error('用法：node panel-service/server.js [init | token 游戏UID]')
  const port = Number(AZUR_PANEL_PORT || '3876')
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('AZUR_PANEL_PORT 必须是 1 至 65535 的整数。')
  const server = panelServer({
    directory: AZUR_PANEL_DATA ? resolve(AZUR_PANEL_DATA) : fileURLToPath(new URL('../panel-data/', import.meta.url)),
    uploadSecret: AZUR_PANEL_UPLOAD_SECRET,
    readToken: AZUR_PANEL_READ_TOKEN,
    ticketToken: AZUR_PANEL_TICKET_TOKEN
  })
  server.on('error', error => {
    console.error(error.code === 'EADDRINUSE' ? '面板端口已被占用：' + port : error.message)
    process.exitCode = 1
  })
  server.listen(port, '127.0.0.1', () => console.log('星原面板服务：http://127.0.0.1:' + port))
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
