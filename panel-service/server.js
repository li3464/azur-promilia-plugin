import { createServer } from 'node:http'
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { initConfig, loadConfig } from './config.js'
import { validateProfile, validUid } from './protocol.js'

export function uidToken (secret, uid) {
  if (!validUid(uid) || !secret || secret.length < 32) throw new Error('UID 或上传密钥无效')
  return createHmac('sha256', secret).update('azur-panel:' + uid).digest('hex')
}

function matchesToken (req, expected) {
  const actual = Buffer.from(req.headers.authorization || '')
  const token = Buffer.from('Bearer ' + expected)
  return actual.length === token.length && timingSafeEqual(actual, token)
}

export function panelServer ({ directory, uploadSecret, readToken }) {
  if (!uploadSecret || uploadSecret.length < 32 || !readToken || readToken.length < 32 || uploadSecret === readToken) {
    throw new Error('请设置两段不同且至少 32 字符的服务密钥')
  }
  return createServer({ requestTimeout: 10_000 }, async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      res.end(JSON.stringify(body))
    }
    const uid = /^\/v1\/profiles\/([0-9]{1,24})$/.exec(req.url)?.[1]
    if (!uid || !validUid(uid)) return send(404, { error: 'not_found' })
    if (!['GET', 'PUT', 'DELETE'].includes(req.method)) return send(405, { error: 'method_not_allowed' })
    const token = req.method === 'GET' ? readToken : uidToken(uploadSecret, uid)
    if (!matchesToken(req, token)) return send(401, { error: 'unauthorized' })
    const path = resolve(directory, uid + '.json')
    try {
      if (req.method === 'GET') return send(200, JSON.parse(await readFile(path, 'utf8')))
      if (req.method === 'DELETE') {
        await rm(path, { force: true })
        return send(200, { removed: true })
      }
      let bytes = 0
      const chunks = []
      for await (const chunk of req) {
        bytes += chunk.length
        if (bytes > 262144) return send(413, { error: 'body_too_large' })
        chunks.push(chunk)
      }
      let profile
      try {
        const input = JSON.parse(Buffer.concat(chunks))
        if (validUid(input?.uid) && input.uid !== uid) return send(400, { error: 'uid_mismatch' })
        profile = validateProfile(input, uid)
      } catch {
        return send(400, { error: 'invalid_profile' })
      }
      await mkdir(directory, { recursive: true })
      const pending = path + '.' + randomUUID() + '.tmp'
      try {
        await writeFile(pending, JSON.stringify(profile), { flag: 'wx', mode: 0o600 })
        await rename(pending, path)
      } finally {
        await rm(pending, { force: true })
      }
      return send(200, { saved: profile.characters.length })
    } catch (error) {
      return send(error.code === 'ENOENT' ? 404 : 500, { error: error.code === 'ENOENT' ? 'not_found' : 'storage_error' })
    }
  })
}

async function main () {
  if (process.argv[2] === 'init') {
    await initConfig()
    console.log('已生成 panel-service/.env。请妥善保管两段密钥。')
    return
  }
  const { AZUR_PANEL_UPLOAD_SECRET, AZUR_PANEL_READ_TOKEN, AZUR_PANEL_PORT, AZUR_PANEL_DATA } = await loadConfig()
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
    readToken: AZUR_PANEL_READ_TOKEN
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
