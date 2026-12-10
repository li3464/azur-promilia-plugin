import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import test from 'node:test'
import { fromExport } from '../panel-service/protocol.js'
import { panelServer, uidToken } from '../panel-service/server.js'
import { handleQuery, replyToCommand } from '../src/commands.js'

const run = promisify(execFile)
const fixture = fileURLToPath(new URL('./fixtures/yoyo-v1.json', import.meta.url))
const input = JSON.parse(await readFile(fixture, 'utf8'))
const uid = input.account.uid
const secret = 's'.repeat(64)
const readToken = 'r'.repeat(64)
const sync = fileURLToPath(new URL('../panel-service/sync.js', import.meta.url))

test('星图 v1 导入保留字符串 ID、观测的零值，并忽略不匹配的配装', () => {
  const profile = fromExport(input)
  assert.equal(profile.uid, uid)
  assert.deepEqual(profile.characters[0].fields, [
    { label: '临阶', value: '0' },
    { label: '灵子实例 ID', value: '90071992547409933' },
    { label: '奇波实例 ID', value: '90071992547409934' },
    { label: '饰品实例 ID', value: '90071992547409935' }
  ])
  const partial = structuredClone(input)
  delete partial.exported_at
  delete partial.characters[0].rank
  partial.promilia.loadouts.characters[0].characterId = '107002'
  assert.deepEqual(fromExport(partial).characters[0].fields, [])
  assert.equal(fromExport(partial).timeSource, 'sync')
  assert.throws(() => fromExport({ ...input, characters: [] }), /暂无角色/)
  assert.throws(() => fromExport({ ...input, exported_at: 'yesterday' }), /导出时间/)
  assert.throws(() => fromExport({ ...input, characters: [{ id: '101010' }] }), /等级/)
  assert.throws(() => fromExport({ ...input, account: { uid: 9007199254740992 } }), /UID/)
})

test('同步 CLI、HTTP 鉴权与保存、QQ 绑定及两种面板出图', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'azur-test-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const server = panelServer({ directory: join(directory, 'store'), uploadSecret: secret, readToken })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const close = () => new Promise(resolve => server.close(resolve))
  t.after(close)
  const base = 'http://127.0.0.1:' + server.address().port
  const previousUrl = process.env.AZUR_PANEL_URL
  const previousToken = process.env.AZUR_PANEL_READ_TOKEN
  const previousRedis = globalThis.redis
  t.after(() => {
    if (previousUrl === undefined) delete process.env.AZUR_PANEL_URL
    else process.env.AZUR_PANEL_URL = previousUrl
    if (previousToken === undefined) delete process.env.AZUR_PANEL_READ_TOKEN
    else process.env.AZUR_PANEL_READ_TOKEN = previousToken
    globalThis.redis = previousRedis
  })
  const bindings = new Map()
  globalThis.redis = {
    hSet: (key, field, value) => bindings.set(key, value),
    hGet: key => bindings.get(key),
    del: key => bindings.delete(key)
  }
  const command = async (msg, render) => {
    const replies = []
    assert.equal(await handleQuery({ msg, user_id: '42', runtime: { render }, reply: text => replies.push(text) }), true)
    assert.equal(replies.length, 1)
    return replies[0]
  }
  delete process.env.AZUR_PANEL_URL
  process.env.AZUR_PANEL_READ_TOKEN = readToken
  assert.match(await command('#星原面板'), /还没有配置/)
  process.env.AZUR_PANEL_URL = base
  assert.match(await command('#星原面板'), /请先发送/)
  assert.match(await command('#星原绑定UID ' + uid), /已绑定/)
  assert.match(await command('#星原面板'), /暂无已同步/)

  const fetchProfile = (method, token, payload) => fetch(base + '/v1/profiles/' + uid, {
    method, headers: { authorization: 'Bearer ' + token },
    body: payload && JSON.stringify(payload)
  })
  const uploadToken = uidToken(secret, uid)
  const upload = (path, token = uploadToken) => run(process.execPath, [sync, path], {
    env: { ...process.env, AZUR_PANEL_URL: base, AZUR_PANEL_SYNC_TOKEN: token }
  })
  assert.equal((await fetchProfile('GET', uploadToken)).status, 401)
  const mismatch = await fetchProfile('PUT', uploadToken, { ...fromExport(input), uid: '42' })
  assert.equal(mismatch.status, 400)
  assert.equal((await mismatch.json()).error, 'uid_mismatch')
  await assert.rejects(upload(fixture, uidToken(secret, '42')), /与导出文件的 UID 不匹配/)
  assert.match((await upload(fixture)).stdout, /已同步 2 名角色/)
  assert.deepEqual(await (await fetchProfile('GET', readToken)).json(), fromExport(input))

  const damaged = join(directory, 'damaged.json')
  await writeFile(damaged, '{')
  await assert.rejects(upload(damaged), /不是有效 JSON/)
  await writeFile(damaged, JSON.stringify({ ...input, gacha: undefined }))
  await assert.rejects(upload(damaged), /缺少有效 UID/)
  assert.equal((await fetchProfile('GET', readToken)).status, 200)
  process.env.AZUR_PANEL_READ_TOKEN = 'wrong'
  assert.match(await command('#星原小玉面板'), /鉴权失败/)
  process.env.AZUR_PANEL_READ_TOKEN = readToken

  for (const [message, heading, entry] of [
    ['#星原面板', '已同步角色', { title: '涂山小玉', command: '20 级' }],
    ['#星原小玉面板', '涂山小玉 · 角色面板', { title: '临阶', command: '0' }]
  ]) {
    const image = await command(message, async (plugin, template, card, options) => {
      assert.equal(template, 'card')
      assert.equal(card.kind, 'panel')
      assert.equal(card.heading, heading)
      assert.ok(card.entries.some(value => value.title === entry.title && value.command === entry.command))
      assert.equal(options.retType, 'base64')
      return 'rendered image'
    })
    assert.equal(image, 'rendered image')
  }
  assert.match(await command('#星原小玉面板', async () => false), /缺失属性未观测/)
  assert.match(await command('#星原诺诺面板'), /没有这个角色/)
  assert.equal((await fetchProfile('DELETE', readToken)).status, 401)
  assert.equal((await fetchProfile('DELETE', uploadToken)).status, 200)
  assert.match(await command('#星原面板'), /暂无已同步/)
  await close()
  assert.match(await command('#星原面板'), /连不上/)
  await assert.rejects(upload(fixture), /无法连接/)
  assert.match(await command('#星原解绑UID'), /已解除绑定/)
})

test('帮助图列出全部面板指令', () => {
  const entries = replyToCommand('#星原帮助').card.entries.map(entry => entry.command)
  for (const command of ['#星原绑定UID 123456789', '#星原解绑UID', '#星原面板', '#星原小玉面板']) {
    assert.ok(entries.includes(command))
  }
})


test('面板初始化生成独立密钥，令牌命令读取配置且重复初始化保留原值', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'azur-config-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const service = join(directory, 'panel-service')
  await mkdir(service)
  await writeFile(join(directory, 'package.json'), '{"type":"module"}')
  const files = ['server.js', 'protocol.js', 'config.js', '.env.example']
  await Promise.all(files.map(file => cp(new URL('../panel-service/' + file, import.meta.url), join(service, file))))
  const executable = join(service, 'server.js')
  const env = { ...process.env }
  delete env.AZUR_PANEL_UPLOAD_SECRET
  delete env.AZUR_PANEL_READ_TOKEN
  const serviceCommand = (...args) => run(process.execPath, [executable, ...args], { env, cwd: directory })
  await serviceCommand('init')
  const configPath = join(service, '.env')
  const config = await readFile(configPath, 'utf8')
  const upload = /^AZUR_PANEL_UPLOAD_SECRET=([a-f0-9]{64})$/m.exec(config)?.[1]
  const read = /^AZUR_PANEL_READ_TOKEN=([a-f0-9]{64})$/m.exec(config)?.[1]
  assert.ok(upload && read && upload !== read)
  assert.equal((await serviceCommand('token', uid)).stdout.trim(), uidToken(upload, uid))
  await assert.rejects(serviceCommand('init'), /已存在/)
  assert.equal(await readFile(configPath, 'utf8'), config)
})
