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
  assert.equal(guide.card.build.gear.length, 2)
  assert.equal(guide.card.build.steps.length, 3)
  assert.equal(guide.link, undefined)
  assert.equal(guide.text, undefined)
  assert.equal(decodeURIComponent(replyToCommand('#星原寒悠悠攻略').link), 'https://wiki.biligame.com/ap/寒悠悠一图流')
  assert.match(replyToCommand('#星原陌生角色攻略').text, /暂未收录/)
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
