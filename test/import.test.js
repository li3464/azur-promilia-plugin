import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createServer, request } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import test from 'node:test'
import { fromExport, maxExportBytes } from '../panel-service/protocol.js'
import { windowsScript } from '../panel-service/import-windows.js'
import { panelServer } from '../panel-service/server.js'
import { handlePrivateFile, handleQuery } from '../src/commands.js'

const run = promisify(execFile)
const uid = '100123456'
const qq = '12345678'
const readToken = 'r'.repeat(64)
const ticketToken = 't'.repeat(64)
const source = {
  format: 'yoyo-data', schema_version: 2, exported_at: '2026-11-28T03:00:00Z',
  account: { uid, password: 'NEVER_PERSIST' },
  characters: [{ id: '101010', instance_id: '90071992547409931', level: 30, hp: 0,
    item: { item_id: '321', level: 12, secret: 'NEVER_PERSIST' },
    equipment: [{ item_id: '654', level: 5 }] }],
  equipment: [
    { item_id: '987', enhance_level: 2, equipped_on: '90071992547409931' },
    { item_id: '123', equipped_on: '999' }
  ],
  gacha: [{ token: 'NEVER_PERSIST' }], inventory: [{ name: 'NEVER_PERSIST' }]
}

async function localService (t, config = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'azur-import-'))
  const server = panelServer({ directory, readToken, uploadSecret: 'u'.repeat(64), ticketToken, ...config })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await new Promise(resolve => server.close(resolve))
    await rm(directory, { recursive: true, force: true })
  })
  return { base: 'http://127.0.0.1:' + server.address().port, directory, server }
}

function post (base, path, value, bearer, ticket) {
  return fetch(base + path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(bearer ? { authorization: 'Bearer ' + bearer } : {}),
      ...(ticket ? { 'x-azur-ticket': ticket } : {})
    },
    body: JSON.stringify(value)
  })
}

test('悠悠 v2 区分观测零值与缺失值，只保留绑定角色的配装', () => {
  const profile = fromExport({ ...source, gacha: undefined })
  assert.deepEqual(profile.characters[0].fields, [
    { label: '生命值', value: '0' },
    { label: '灵子', value: 'ID 321 · 等级 12' },
    { label: '装备', value: 'ID 654 · 等级 5' },
    { label: '装备', value: 'ID 987 · 强化 2' }
  ])
  assert.doesNotMatch(JSON.stringify(profile), /NEVER_PERSIST/)
  assert.throws(() => fromExport({ ...source, items: {} }), /yoyo-data/)
})

test('票据、长期令牌、导入上限、保密和 H5 安全头', async t => {
  let instant = Date.now()
  const { base, directory } = await localService(t, { now: () => instant })
  const page = await fetch(base + '/import?ticket=dummy')
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer')
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(page.headers.get('cache-control'), 'no-store')
  assert.match(await page.text(), /选择或拖入 data.json[\s\S]*粘贴 JSON[\s\S]*azur-sync\.cmd[\s\S]*手机怎么用/)
  const client = await fetch(base + '/import-client.js')
  const script = await client.text()
  assert.match(script, /history\.replaceState/)
  assert.doesNotMatch(script, /innerHTML/)
  assert.equal((await post(base, '/v1/import-tickets', { qq }, readToken)).status, 401)
  assert.equal((await post(base, '/v1/import-tickets', { qq: 'bad' }, ticketToken)).status, 400)
  const issue = await post(base, '/v1/import-tickets', { qq }, ticketToken)
  assert.equal(issue.headers.get('cache-control'), 'no-store')
  const { ticket, syncToken, expiresAt } = await issue.json()
  assert.ok(Date.parse(expiresAt) - instant <= 1800_000 && Date.parse(expiresAt) - instant > 1799_000)
  assert.equal((await post(base, '/v1/import', source, undefined, ticket + 'x')).status, 401)
  const [payload, signature] = ticket.split('.')
  const changed = (payload[0] === 'A' ? 'B' : 'A') + payload.slice(1) + '.' + signature
  assert.equal((await post(base, '/v1/import', source, changed)).status, 401)
  const tooLarge = await new Promise((resolve, reject) => {
    const req = request(base + '/v1/import', {
      method: 'POST', headers: { authorization: 'Bearer ' + ticket, 'content-length': maxExportBytes + 1 }
    }, response => { response.resume(); resolve(response.statusCode) })
    req.on('error', reject)
    req.end()
  })
  assert.equal(tooLarge, 413)
  assert.equal((await fetch(base + '/v1/bindings/' + qq)).status, 401)
  assert.equal((await post(base, '/v1/import-session', {}, undefined, ticket)).status, 200)
  const saved = await post(base, '/v1/import', source, undefined, ticket)
  assert.equal(saved.status, 200)
  assert.deepEqual(await saved.json(), { uid, saved: 1, characters: ['涂山小玉'], observedAt: '2026-11-28T03:00:00.000Z' })
  const other = await (await post(base, '/v1/import-tickets', { qq: '23456789' }, ticketToken)).json()
  assert.equal((await post(base, '/v1/import', source, other.syncToken)).status, 409)
  instant += 1800_001
  assert.equal((await post(base, '/v1/import', source, ticket)).status, 401)
  assert.equal((await post(base, '/v1/import-session', {}, ticket)).status, 401)
  const sanitized = fromExport(source)
  sanitized.characters[0].fields.push({ label: '登录令牌', value: 'NEVER_PERSIST' })
  assert.equal((await post(base, '/v1/import', sanitized, syncToken)).status, 200)
  const savedFile = await readFile(join(directory, uid + '.json'), 'utf8')
  assert.doesNotMatch(savedFile, /NEVER_PERSIST|gacha|inventory/)
  assert.match(savedFile, /强化 2/)
  const binding = await fetch(base + '/v1/bindings/' + qq, { headers: { authorization: 'Bearer ' + readToken } })
  assert.deepEqual((await binding.json()).uids, [uid])
  const apiProfile = await fetch(base + '/v1/profiles/' + uid, { headers: { authorization: 'Bearer ' + readToken } })
  assert.equal((await apiProfile.json()).importQQ, undefined)
})

test('QQ 专属链接导入后直接出图、刷新切换新 UID、私聊保护凭据', async t => {
  const { base } = await localService(t)
  const disabled = await localService(t, { ticketToken: undefined })
  const previous = { ...process.env }
  const originalRedis = globalThis.redis
  t.after(() => {
    for (const key of ['AZUR_PANEL_URL', 'AZUR_PANEL_PUBLIC_URL', 'AZUR_PANEL_TICKET_TOKEN', 'AZUR_PANEL_READ_TOKEN']) {
      if (previous[key] === undefined) delete process.env[key]
      else process.env[key] = previous[key]
    }
    globalThis.redis = originalRedis
  })
  Object.assign(process.env, { AZUR_PANEL_URL: base, AZUR_PANEL_READ_TOKEN: readToken })
  delete process.env.AZUR_PANEL_TICKET_TOKEN
  delete process.env.AZUR_PANEL_PUBLIC_URL
  const accounts = new Map()
  globalThis.redis = {
    hGet: (key, field) => accounts.get(key)?.[field],
    hGetAll: key => accounts.get(key) || {},
    hSet: (key, fields) => accounts.set(key, { ...accounts.get(key), ...fields }),
    del: key => accounts.delete(key)
  }
  const send = async (msg, extra = {}) => {
    const replies = []
    const cards = []
    assert.equal(await handleQuery({ msg, user_id: qq, reply: value => replies.push(value), runtime: {
      render: async (plugin, template, card) => { cards.push(card); return 'image' }
    }, ...extra }), true)
    assert.equal(replies.length, 1)
    return [replies[0], cards[0]]
  }
  assert.match((await send('!导入数据'))[0], /AZUR_PANEL_TICKET_TOKEN/)
  process.env.AZUR_PANEL_TICKET_TOKEN = ticketToken
  assert.match((await send('！ 面板教程'))[0], /私聊把 data\.json 文件发给我/)
  process.env.AZUR_PANEL_PUBLIC_URL = 'https://panel.example.test'
  process.env.AZUR_PANEL_URL = disabled.base
  assert.match((await send('#星原导入帮助'))[0], /AZUR_PANEL_TICKET_TOKEN/)
  process.env.AZUR_PANEL_URL = base
  assert.doesNotMatch((await send('!面板导入', { isGroup: true }))[0], /https:/)
  let direct
  const group = await send('!导入数据', {
    isGroup: true, self_id: '42', makeForwardMsg: nodes => nodes,
    bot: { pickFriend: () => ({ sendMsg: value => { direct = value } }) }
  })
  assert.match(group[0], /通过私聊/)
  assert.ok(Array.isArray(direct) && direct.length === 3)
  const url = new URL(direct[1].message)
  assert.equal(url.origin, 'https://panel.example.test')
  assert.equal(url.pathname, '/import')
  const ticket = new URLSearchParams(url.hash.slice(1)).get('ticket')
  assert.equal((await post(base, '/v1/import', source, undefined, ticket)).status, 200)
  assert.equal(accounts.size, 0)
  assert.equal((await send('!面板'))[1].heading, '已同步角色')
  assert.equal((await send('!小玉面板'))[1].heading, '涂山小玉 · 角色面板')
  assert.match((await send('!uid'))[1].entries[0].title, new RegExp(uid))
  const secondUid = '300100200'
  const snapshot = { ...source, account: { uid: secondUid } }
  assert.equal((await post(base, '/v1/import', snapshot, ticket)).status, 200)
  const refresh = await send('!更新面板')
  assert.match(refresh[1].summary, /获取角色面板数据成功/)
  const state = accounts.get('azur-promilia:account:' + qq)
  assert.equal(state.uid, secondUid)
  assert.deepEqual(state.uids.split(','), [uid, secondUid])
})

test('Windows 纯文本同步脚本校验参数并在 Windows 原生运行', async t => {
  const { base, directory, server } = await localService(t)
  const payloads = []
  server.on('request', req => {
    if (req.url !== '/v1/import') return
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => payloads.push(Buffer.concat(chunks).toString()))
  })
  const { syncToken } = await (await post(base, '/v1/import-tickets', { qq }, ticketToken)).json()
  assert.throws(() => windowsScript('https://panel.example.test/&echo', syncToken))
  assert.throws(() => windowsScript(base, syncToken + '&echo'))
  const script = windowsScript(base, syncToken)
  assert.match(script, /DisableDelayedExpansion/)
  assert.doesNotMatch(script, /ExecutionPolicy|RunAs|node\.exe/i)
  if (process.platform !== 'win32') return
  const cmd = join(directory, 'azur-sync.cmd')
  const file = join(directory, 'data & test.json')
  await Promise.all([writeFile(cmd, script), writeFile(file, JSON.stringify(source))])
  const { stdout } = await run('cmd.exe', ['/d', '/s', '/c', '""' + cmd + '" "' + file + '" < nul"'], {
    windowsVerbatimArguments: true, timeout: 15000, windowsHide: true
  }).catch(error => assert.fail(error.stdout + '\n' + error.stderr + '\n' + JSON.stringify(payloads)))
  assert.match(stdout, /Imported UID/)
  assert.doesNotMatch(await readFile(join(directory, uid + '.json'), 'utf8'), /NEVER_PERSIST/)
  // Exercise the same cmd script with the original v1 fixture.
  const fixture = fileURLToPath(new URL('./fixtures/yoyo-v1.json', import.meta.url))
  const v1 = await run('cmd.exe', ['/d', '/s', '/c', '""' + cmd + '" "' + fixture + '" < nul"'], {
    windowsVerbatimArguments: true, timeout: 15000, windowsHide: true
  }).catch(error => assert.fail(error.stdout + '\n' + error.stderr + '\n' + JSON.stringify(payloads)))
  assert.match(v1.stdout, /characters: 2/)
  const richFile = fileURLToPath(new URL('./fixtures/yoyo-rich.json', import.meta.url))
  const rich = await run('cmd.exe', ['/d', '/s', '/c', '""' + cmd + '" "' + richFile + '" < nul"'], {
    windowsVerbatimArguments: true, timeout: 15000, windowsHide: true
  }).catch(error => assert.fail(error.stdout + '\n' + error.stderr))
  assert.match(rich.stdout, /characters: 8/)
  const saved = JSON.parse(await readFile(join(directory, '999999999999999999.json'), 'utf8')).characters[0]
  assert.equal(saved.stats.find(stat => stat.key === 'hp').base, '4500')
  assert.equal(saved.skills[0].level, 6)
  assert.equal(saved.equipment[1].sub[0].value, '2')
  assert.equal(saved.pet.configId, '500220')
  const revision3 = fileURLToPath(new URL('./fixtures/yoyo-v1-panel.json', import.meta.url))
  const v3 = await run('cmd.exe', ['/d', '/s', '/c', '""' + cmd + '" "' + revision3 + '" < nul"'], {
    windowsVerbatimArguments: true, timeout: 15000, windowsHide: true
  }).catch(error => assert.fail(error.stdout + '\n' + error.stderr))
  assert.match(v3.stdout, /characters: 8/)
  const v3Saved = JSON.parse(await readFile(join(directory, '19999999999.json'), 'utf8'))
  const original = JSON.parse(await readFile(revision3, 'utf8'))
  assert.deepEqual(v3Saved.characters, fromExport(original).characters)
})


test('QQ 私聊文件通过原始段、ICQQ 和 OneBot 导入并立即绑定，其他文件放行', async t => {
  const qq = '76543210'
  const { base, directory, server } = await localService(t)
  const envKeys = ['AZUR_PANEL_URL', 'AZUR_PANEL_PUBLIC_URL', 'AZUR_PANEL_TICKET_TOKEN', 'AZUR_PANEL_READ_TOKEN']
  const env = new Map(envKeys.map(key => [key, process.env[key]]))
  const oldRedis = globalThis.redis
  t.after(() => {
    for (const [key, val] of env) {
      if (val === undefined) delete process.env[key]
      else process.env[key] = val
    }
    globalThis.redis = oldRedis
  })
  Object.assign(process.env, { AZUR_PANEL_URL: base, AZUR_PANEL_READ_TOKEN: readToken, AZUR_PANEL_TICKET_TOKEN: ticketToken })
  delete process.env.AZUR_PANEL_PUBLIC_URL
  const accounts = new Map()
  globalThis.redis = {
    hGet: (key, field) => accounts.get(key)?.[field],
    hGetAll: key => accounts.get(key) || {},
    hSet: (key, fields) => accounts.set(key, { ...accounts.get(key), ...fields })
  }
  const uploads = []
  server.on('request', req => {
    if (req.url !== '/v1/import') return
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => uploads.push(JSON.parse(Buffer.concat(chunks))))
  })
  const altUid = '300400500'
  const path = join(directory, 'onebot-cache.json')
  await writeFile(path, JSON.stringify({ ...source, account: { uid: altUid } }))
  const fixture = await readFile(new URL('./fixtures/yoyo-v1.json', import.meta.url), 'utf8')
  const files = {
    '/v1': fixture, '/v2': JSON.stringify(source), '/other': '{"different":"data"}',
    '/broken': '{bad', '/broken-yoyo': '{"format":"yoyo-data",',
    '/version': '{"format":"yoyo-data","schema_version":900}'
  }
  let downloads = 0
  const media = createServer((req, res) => {
    downloads++
    if (req.url === '/big') {
      res.write(Buffer.alloc(maxExportBytes))
      return res.end('X')
    }
    res.end(files[req.url])
  }).listen(0, '127.0.0.1')
  await once(media, 'listening')
  t.after(() => new Promise(resolve => media.close(resolve)))
  const url = 'http://127.0.0.1:' + media.address().port

  const runEvent = async (handler, event, render = false) => {
    const replies = []
    const cards = []
    const result = await handler({ user_id: qq, isPrivate: true, ...event,
      reply: value => replies.push(value), runtime: { render: async (_, __, card) => {
        cards.push(card)
        return render ? 'IMAGE' : undefined
      } }
    })
    return { result, replies, cards }
  }
  const fileEvent = (suffix, name = 'data.json') => ({ file: { name, url: url + suffix } })
  for (const event of [fileEvent('/other'), fileEvent('/broken'), fileEvent('/other', 'test.pdf'),
    { message_type: 'group', ...fileEvent('/v2') }, { isGroup: true, ...fileEvent('/v2') }]) {
    assert.deepEqual(await runEvent(handlePrivateFile, event), { result: false, replies: [], cards: [] })
  }
  assert.equal(downloads, 2)
  assert.match((await runEvent(handleQuery, { msg: '!导入数据', isGroup: true })).replies[0], /无需外网域名.*请勿发到群里/)
  assert.match((await runEvent(handleQuery, { msg: '！导入数据' })).replies[0], /手机 QQ 和电脑 QQ/)
  assert.match((await runEvent(handlePrivateFile, fileEvent('/other', 'data.zip'))).replies[0], /请发送星图或悠悠导出的 data.json/)
  assert.match((await runEvent(handlePrivateFile, fileEvent('/broken'))).replies[0], /格式损坏/)
  assert.match((await runEvent(handlePrivateFile, fileEvent('/version'))).replies[0], /yoyo-data v1\/v2/)
  assert.match((await runEvent(handlePrivateFile, fileEvent('/big'))).replies[0], /超过 20 MiB/)
  assert.match((await runEvent(handlePrivateFile, { file: { name: 'data.json', size: maxExportBytes + 1 } })).replies[0], /超过 20 MiB/)

  const v1 = await runEvent(handlePrivateFile, fileEvent('/v1', 'DATA.JSON'), true)
  assert.equal(v1.result, 'return')
  assert.deepEqual(v1.replies, ['IMAGE'])
  assert.match(v1.cards[0].summary, /已自动绑定 QQ/)
  assert.deepEqual((await runEvent(handlePrivateFile, fileEvent('/other', 'data.zip'))).replies, [])
  assert.match((await runEvent(handlePrivateFile, fileEvent('/broken-yoyo'))).replies[0], /格式损坏/)
  const v2 = await runEvent(handlePrivateFile, {
    file: { name: 'data.json', fid: 'legacy-id' },
    message: [{ type: 'file', data: { file: 'data.json', url: url + '/v2' } }]
  })
  assert.equal(v2.result, 'return')
  assert.match(v2.replies[0], new RegExp('已导入 UID ' + uid + '.*涂山小玉'))
  assert.match((await runEvent(handlePrivateFile, {
    message: [{ type: 'file', name: 'data.json', fid: 'icqq-id' }],
    friend: { getFileUrl: id => { assert.equal(id, 'icqq-id'); return url + '/v2' } }
  })).replies[0], /已导入/)
  const onebot = await runEvent(handlePrivateFile, {
    message: [{ type: 'file', data: { file: 'data.json', file_id: 'ob-id', file_hash: 'lag-hash' } }],
    bot: { sendApi: (action, params) => {
      assert.equal(params.file_id, 'ob-id')
      if (action === 'get_private_file_url') {
        assert.equal(params.file_hash, 'lag-hash')
        return { status: 'failed', retcode: 1404 }
      }
      assert.equal(action, 'get_file')
      assert.equal(params.file, 'ob-id')
      return { status: 'ok', data: { path } }
    } }
  })
  assert.match(onebot.replies[0], new RegExp('已导入 UID ' + altUid))
  assert.equal(accounts.get('azur-promilia:account:' + qq).uid, altUid)
  const binding = await fetch(base + '/v1/bindings/' + qq, { headers: { authorization: 'Bearer ' + readToken } })
  assert.deepEqual((await binding.json()).uids, [JSON.parse(fixture).account.uid, uid, altUid])
  assert.equal(uploads.length, 4)
  assert.ok(uploads.every(upload => upload.uid && !upload.account && !upload.format))
  assert.doesNotMatch(JSON.stringify(uploads), /NEVER_PERSIST|gacha|inventory/)
  assert.equal((await runEvent(handleQuery, { msg: '!小玉面板' }, true)).cards[0].heading, '涂山小玉 · 角色面板')

  await runEvent(handleQuery, { msg: '!导入数据' })
  const now = Date.now
  Date.now = () => now() + 10 * 60_000 + 1
  try {
    assert.equal((await runEvent(handlePrivateFile, fileEvent('/other', 'untouched.txt'))).result, false)
  } finally {
    Date.now = now
  }
})
