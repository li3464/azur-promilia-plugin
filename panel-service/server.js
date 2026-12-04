import { createServer } from 'node:http'
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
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
        profile = validateProfile(JSON.parse(Buffer.concat(chunks)), uid)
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

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { AZUR_PANEL_UPLOAD_SECRET, AZUR_PANEL_READ_TOKEN, AZUR_PANEL_PORT, AZUR_PANEL_DATA } = process.env
  if (process.argv[2] === 'token') {
    if (!AZUR_PANEL_UPLOAD_SECRET) throw new Error('请设置 AZUR_PANEL_UPLOAD_SECRET')
    console.log(uidToken(AZUR_PANEL_UPLOAD_SECRET, process.argv[3] || ''))
  } else {
    const port = Number(AZUR_PANEL_PORT || '3876')
    panelServer({
      directory: resolve(AZUR_PANEL_DATA || 'panel-data'),
      uploadSecret: AZUR_PANEL_UPLOAD_SECRET,
      readToken: AZUR_PANEL_READ_TOKEN
    }).listen(port, '127.0.0.1', () => console.log('星原面板服务：http://127.0.0.1:' + port))
  }
}
