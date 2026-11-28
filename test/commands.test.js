import assert from 'node:assert/strict'
import test from 'node:test'
import { commands, replyToCommand } from '../src/commands.js'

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

test('图鉴支持别名和错字，攻略提供已核实的链接', () => {
  assert.match(replyToCommand('#星原凃山小玉图鉴'), /^涂山小玉｜5 星/)
  assert.match(replyToCommand('#星原小玉图鉴'), /风、光/)
  assert.ok(decodeURIComponent(replyToCommand('#星原小玉攻略')).includes('https://wiki.biligame.com/ap/涂山小玉一图流'))
  assert.match(replyToCommand('#星原陌生角色攻略'), /暂未收录/)
})
