import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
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
    hSet: (key, fields) => bindings.set(key, { ...bindings.get(key), ...fields }),
    hGetAll: key => bindings.get(key) || {},
    hGet: (key, field) => bindings.get(key)?.[field],
    del: key => bindings.delete(key)
  }
  const command = async (msg, render, event = {}) => {
    const replies = []
    assert.equal(await handleQuery({ msg, user_id: '42', runtime: { render }, reply: text => replies.push(text), ...event }), true)
    assert.equal(replies.length, 1)
    return replies[0]
  }
  delete process.env.AZUR_PANEL_URL
  process.env.AZUR_PANEL_READ_TOKEN = readToken
  assert.match(await command('#星原面板 ' + uid), /还没有配置/)
  process.env.AZUR_PANEL_URL = base
  for (const msg of ['!面板', '!小玉面板', '!更新面板']) {
    assert.match(await command(msg), /请先发送【#星原绑定uid 你的UID】.*【!绑定uid 你的UID】/)
  }
  assert.match(await command('!绑定uid 000'), /UID 格式不正确/)
  assert.match(await command('!绑定uid abc'), /UID 格式不正确/)
  assert.match(await command('#星原绑定UID ' + uid), /绑定星原 UID 成功/)
  assert.match(await command('#星原面板'), /暂无已同步/)
  assert.match(await command('#星原更新面板'), /panel-service\/sync\.js/)
  assert.match(await command('!绑定uid ' + uid), /这个星原 UID 已绑定/)
  assert.match(await command('星原 uID'), new RegExp('1\\. ' + uid + ' · ☑ 当前使用'))
  assert.equal(await command('!uid', async (plugin, template, card) => {
    assert.equal(card.heading, '星原 UID 绑定列表')
    assert.equal(card.entries[0].command, '☑ 当前使用')
    return 'uid image'
  }), 'uid image')
  assert.match(await command('!切换uid'), /当前只绑定了一个/)
  assert.match(await command('#星原绑定+123456789'), /绑定星原 UID 成功：123456789/)
  assert.match(await command('#星原切换uid'), new RegExp(uid))
  assert.match(await command('#星原切换UID123456789'), /已切换至星原 UID：123456789/)
  assert.match(await command('#星原删除uid'), new RegExp(uid + ' · ☑ 当前使用'))
  assert.match(await command('#星原删除uid 123456789'), /尚未绑定/)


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
  assert.match(await command('!更新面板 ' + uid), /鉴权失败/)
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
  assert.match(await command('星原 面板列表'), /涂山小玉/)
  assert.equal(await command('#星原 面板更新', async (plugin, template, card) => {
    assert.match(card.summary, /获取角色面板数据成功.*涂山小玉、米砂/)
    assert.match(card.note, /快照时间/)
    assert.match(card.hint, /【#星原角色名面板】/)
    assert.match(card.source, /面板同步服务/)
    return 'refresh list image'
  }), 'refresh list image')
  assert.match(await command('！ 更新面板'), /请求过快，请 \d+ 秒后再试/)
  const now = Date.now
  Date.now = () => now() + 21_000
  try {
    assert.match(await command('!更新面板'), /面板快照未变化/)
    const changed = fromExport(input)
    changed.characters[0].level++
    assert.equal((await fetchProfile('PUT', uploadToken, changed)).status, 200)
    Date.now = () => now() + 42_000
    assert.match(await command('!更新面板'), /获取角色面板数据成功/)
  } finally {
    Date.now = now
  }
  assert.match(await command('星原 凃山小玉 详情' + uid, undefined, { user_id: '43' }), /涂山小玉 · 角色面板/)
  assert.match(await command('#星原小玉面板', undefined, {
    user_id: '43', atBot: true, self_id: 99, message: [{ type: 'at', qq: 99 }, { type: 'at', qq: 42 }]
  }), /涂山小玉 · 角色面板/)
  assert.match(await command('#星原小玉面板', undefined, { at: 43 }), /群友还没有绑定/)
  assert.match(await command('#星原小玉面板', undefined, {
    message: [{ type: 'at', qq: 42 }, { type: 'at', qq: 43 }]
  }), /只 @ 一位/)
  assert.match(await command('!小玉面板 ' + uid, undefined, { user_id: '43' }), /涂山小玉 · 角色面板/)
  assert.match(await command('！ 小玉面板', undefined, {
    user_id: '43', message: [{ type: 'at', qq: 42 }]
  }), /涂山小玉 · 角色面板/)
  assert.match(await command('!绑定uid ' + uid, undefined, { user_id: '43' }), /绑定星原 UID 成功/)
  assert.match(await command('！ 解绑UID', undefined, { user_id: '43' }), /已解除绑定/)
  assert.match(await command('#星原UID', undefined, { user_id: '43' }), /请先发送/)
  assert.equal(await handleQuery({ msg: '#星原小玉伤害' }), false)

  assert.match(await command('!诺诺面板'), /暂无【诺诺】的面板数据.*sync\.js.*【#星原更新面板】/)
  assert.match(await command('#星原未知角色面板'), /未能识别角色【未知角色】/)
  assert.match(await command('!面板 123456789'), /暂无已同步.*【#星原更新面板】/)
  assert.equal((await fetchProfile('DELETE', readToken)).status, 401)
  assert.equal((await fetchProfile('DELETE', uploadToken)).status, 200)
  assert.match(await command('#星原面板'), /暂无已同步/)
  await close()
  assert.match(await command('#星原面板'), /连不上/)
  assert.match(await command('!更新面板 ' + uid, undefined, { user_id: '44' }), /连不上/)
  await assert.rejects(upload(fixture), /无法连接/)
  assert.match(await command('#星原解绑UID'), /已解除绑定/)
})

test('帮助图列出全部面板指令', () => {
  const entries = replyToCommand('#星原帮助').card.groups.flatMap(group => group.entries.map(entry => entry.command))
  for (const command of ['#星原绑定uid 123456789', '#星原删除uid', '#星原切换uid', '#星原uid', '#星原更新面板', '#星原面板', '#星原小玉面板', '#星原强制更新']) {
    assert.ok(entries.includes(command))
  }
})


test('面板初始化生成独立密钥，令牌命令读取配置且重复初始化保留原值', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'azur-config-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const service = join(directory, 'panel-service')
  await mkdir(service)
  await writeFile(join(directory, 'package.json'), '{"type":"module"}')
  const files = ['server.js', 'protocol.js', 'config.js', 'import-page.js', '.env.example']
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
  const ticket = /^AZUR_PANEL_TICKET_TOKEN=([a-f0-9]{64})$/m.exec(config)?.[1]
  assert.ok(ticket && ticket !== upload && ticket !== read)
  await writeFile(configPath, config.replace(/^AZUR_PANEL_TICKET_TOKEN=.*$/m, ''))
  await serviceCommand('init')
  const migrated = await readFile(configPath, 'utf8')
  assert.match(migrated, new RegExp(upload))
  assert.match(migrated, new RegExp(read))
  assert.match(migrated, /AZUR_PANEL_TICKET_TOKEN=[a-f0-9]{64}/)
  await serviceCommand('init')
  assert.equal(await readFile(configPath, 'utf8'), migrated)
})


test('插件入口区分面板刷新及插件强制更新，只允许群聊主人更新', async t => {
  const root = await mkdtemp(join(tmpdir(), 'azur-entry-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const directory = join(root, 'plugins', 'azur')
  await Promise.all([
    mkdir(join(directory, 'src'), { recursive: true }),
    mkdir(join(root, 'lib', 'plugins'), { recursive: true })
  ])
  await Promise.all([
    writeFile(join(root, 'package.json'), '{"type":"module"}'),
    writeFile(join(root, 'lib', 'plugins', 'plugin.js'), 'export default class { constructor (config) { this.rule = config.rule } }'),
    cp(new URL('../index.js', import.meta.url), join(directory, 'index.js')),
    cp(new URL('../src/command-patterns.js', import.meta.url), join(directory, 'src', 'command-patterns.js')),
    cp(new URL('../src/messages.js', import.meta.url), join(directory, 'src', 'messages.js')),
    writeFile(join(directory, 'src', 'runtime.js'), 'export const handleQuery = () => true; export const handlePrivateFile = e => e.consume ? "return" : false; export const reloadCommands = () => {}'),
    writeFile(join(directory, 'src', 'update.js'), 'export const updatePlugin = (_, { force }) => force ? "forced" : "normal"')
  ])
  const { AzurPromilia } = await import(pathToFileURL(join(directory, 'index.js')))
  const plugin = new AzurPromilia()
  assert.equal(await plugin.accept({}), false)
  assert.equal(await plugin.accept({ consume: true }), 'return')
  const route = msg => plugin.rule.find(rule => new RegExp(rule.reg).test(msg))?.fnc
  assert.equal(route('#星原更新面板'), 'query')
  assert.equal(route('星原 强制更新'), 'update')
  assert.equal(route('#星原更新'), 'update')
  assert.equal(route('#喵喵强制更新'), undefined)
  assert.equal(route('！ 更新'), 'update')
  assert.equal(route('!强制更新'), 'update')
  assert.equal(route('！ 更新面板'), 'query')
  assert.equal(route('!小玉面板 123456789'), 'query')
  assert.equal(route('!这是普通消息'), undefined)
  assert.equal(route('！'), undefined)
  const replies = []
  const reply = message => replies.push(message)
  assert.equal(await plugin.update({ msg: '#星原强制更新', isMaster: true, reply }), false)
  assert.equal(await plugin.update({ msg: '#星原强制更新', isGroup: true, reply }), true)
  assert.match(replies.pop(), /只有机器人主人/)
  for (const [msg, expected] of [['#星原更新', 'normal'], ['#星原强制更新', 'forced'], ['！ 更新', 'normal'], ['!强制更新', 'forced']]) {
    await plugin.update({ msg, isMaster: true, isGroup: true, reply })
    assert.equal(replies.pop(), expected)
  }
})
