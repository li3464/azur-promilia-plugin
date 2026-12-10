import assert from 'node:assert/strict'
import test from 'node:test'
import { commands, handleQuery, replyToCommand } from '../src/commands.js'

test('星原专属命令可带 #，不匹配原神或旧插件的命令', () => {
  for (const message of ['#星原帮助', '星原帮助', '#星原 涂山小玉 图鉴', '#星原角色列表']) {
    assert.ok(commands.some(reg => new RegExp(reg).test(message)), message)
    assert.ok(replyToCommand(message), message)
  }
  for (const message of ['#帮助', '#涂山小玉攻略', '#原神角色图鉴', '悠悠帮助']) {
    assert.ok(!commands.some(reg => new RegExp(reg).test(message)), message)
    assert.equal(replyToCommand(message), undefined)
  }
})

test('图鉴支持别名和错字，小玉攻略直接出图', () => {
  assert.match(replyToCommand('#星原凃山小玉图鉴').text, /^涂山小玉｜5 星/)
  const character = replyToCommand('#星原小玉图鉴')
  assert.equal(character.card.kind, 'character')
  assert.equal(character.card.heading, '涂山小玉')
  assert.match(encodeURIComponent(`${character.card.kind}-${character.card.title}`), /^[a-z0-9-]+$/)
  assert.match(character.card.character.portrait, /^https:\/\/patchwiki\.biligame\.com\//)
  assert.match(character.text, /风、光/)
  const guide = replyToCommand('#星原小玉攻略')
  assert.equal(guide.card.kind, 'guide')
  assert.deepEqual(guide.card.build.team.map(member => member.name), ['涂山小玉', '枫糖', '米砂'])
  assert.equal(guide.card.equipmentGroups.length, 3)
  assert.ok(guide.card.equipmentGroups[0].items.find(item => item.name === '雾追者').image)
  assert.ok(guide.card.equipmentGroups[1].items.find(item => item.name === '折纸寄情').image)
  assert.equal(guide.card.alternateTeams.length, 2)
  assert.ok(guide.card.alternateTeams[0].portraits.every(member => member.image))
  assert.equal(guide.card.build.steps.length, 3)
  assert.equal(guide.link, undefined)
  assert.equal(guide.text, undefined)
  assert.equal(replyToCommand('#星原寒悠悠攻略').card.kind, 'guide')
  assert.match(replyToCommand('#星原陌生角色攻略').text, /暂未收录/)
})

test('22 名国服首发可玩角色都有独立图片攻略和替代方案', () => {
  const launchRoster = [
    '涂山小玉', '阿比', '法兰塔', '红宝石', '姬瑟贝露', '兰香子', '璐璐卡', '米砂',
    '末音', '佩佩', '夏儿', '艾妮丝', '枫糖', '寒悠悠', '卡塔露', '莉莉', '米蒂',
    '诺诺', '芃芃', '忒拉拉', '西芙莉雅', '星临者'
  ]
  for (const name of launchRoster) {
    const reply = replyToCommand(`#星原${name}攻略`)
    assert.equal(reply.card.heading, name)
    assert.equal(reply.card.build.steps.length, 3)
    for (const category of ['weapons', 'spirits', 'equipment', 'teams']) {
      assert.ok(reply.card.options[category].length >= 2, `${name}: ${category}`)
    }
    for (const team of reply.card.options.teams) {
      assert.ok(team.members.every(member => launchRoster.includes(member)), `${name}: ${team.name}`)
    }
    assert.equal(reply.link, undefined)
  }
  assert.match(replyToCommand('#星原源千代攻略').text, /暂未收录/)
})

test('小玉攻略渲染失败时不发送消息', async () => {
  const replies = []
  const event = {
    msg: '#星原涂山小玉攻略',
    runtime: { render: async () => false },
    reply: async message => replies.push(message)
  }
  assert.equal(await handleQuery(event), true)
  assert.deepEqual(replies, [])
})


test('感叹号快捷前缀支持静态查询和别名，普通消息及未知角色不响应', async () => {
  for (const message of ['!帮助', '！ 帮助', '!面板帮助', '！菜单']) {
    assert.match(replyToCommand(message).text, /可代替 #星原/)
  }
  assert.equal(replyToCommand('！ 角色列表').card.kind, 'roster')
  assert.equal(replyToCommand('!凃山小玉 图鉴').card.heading, '涂山小玉')
  assert.equal(replyToCommand('！小玉攻略').card.kind, 'guide')
  for (const msg of ['!', '！', '!这是普通消息', '!别的插件攻略', '！未知角色面板', '!绑定其他插件', '!小玉伤害']) {
    assert.equal(await handleQuery({ msg, reply: () => assert.fail(msg) }), false, msg)
  }
  assert.match(replyToCommand('#星原未知角色攻略').text, /暂未收录/)
})
