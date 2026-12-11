import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { fromExport, importProfile, validateProfile } from '../panel-service/protocol.js'
import { makePanelView } from '../src/panel-view.js'

const read = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'))
const rich = await read('./fixtures/yoyo-rich.json')
const v1 = await read('./fixtures/yoyo-v1.json')
const lore = new Map((await read('../data/characters.json')).map(character => [character.name, character]))
const { icons } = await read('../data/wiki.json')

test('公测导出 revision 3 以实例关联灵子、饰品、奇波及同角色属性模块', () => {
  const input = structuredClone(v1)
  const row = input.characters[0]
  const equip = input.promilia.loadouts.characters[0]
  input.items = [
    { guid: equip.soulEssenceId, item_id: '10121', level: 22, rank: 2, attrs: [{ attr_id: 501, attr_val: 0 }] },
    { guid: '4444', item_id: '10122', level: 40, token: 'other-inventory' }
  ]
  input.promilia.export_revision = 3
  input.promilia.ornaments = [{ guid: equip.ornamentIds[1], config_id: 88002, lv: 11, quality: 4,
    main_attr: { attr_id: 712, value: 100 }, affixes: [{ attr_id: 713, value: 2.25 }] }]
  input.promilia.petIndividuals = [{ guid: equip.petInstanceId, config_id: 500313, lv: 25, nickname: 'PRIVATE' }]
  input.promilia.heroAttributes = { characters: [
    { hero_guid: row.instance_id, hero_conf_id: row.id, type: 0, attrs: [{ attr_id: 991, value: '90071992547409990' }],
      skills: [{ skill_id: 456, level: 7 }] },
    { hero_guid: row.instance_id, hero_conf_id: row.id, type: 2, attrs: { 991: 42 },
      skills: [{ id: 456, level: 8 }] },
    { hero_guid: row.instance_id, hero_conf_id: '999999', type: 0, attrs: { 5: 87 } }
  ] }
  const profile = fromExport(input)
  const panel = profile.characters[0]
  assert.equal(panel.soulEssence.configId, '10121')
  assert.equal(panel.soulEssence.main[0].value, '0')
  assert.equal(panel.equipment[0], null)
  assert.equal(panel.equipment[1].slot, 2)
  assert.equal(panel.equipment[1].main[0].id, '712')
  assert.equal(panel.equipment[1].sub[0].value, '2.25')
  assert.equal(panel.pet.configId, '500313')
  assert.equal(panel.pet.level, 25)
  assert.deepEqual(panel.stats, [
    { id: '991', value: '90071992547409990', scope: '0' }, { id: '991', value: '42', scope: '2' }
  ])
  assert.deepEqual(panel.skills.map(skill => skill.level), [7, 8])
  assert.doesNotMatch(JSON.stringify(profile), /PRIVATE|other-inventory/)
  assert.deepEqual(importProfile(profile), profile)
})

test('完整角色海报只展示真实观测，显示拆分、百分号、技能、配置名及六宫格', () => {
  const profile = fromExport(rich)
  const panel = profile.characters[0]
  const view = makePanelView(profile, panel, lore, icons)
  assert.equal(view.who.accent, '#66edc3')
  assert.equal(view.who.rank, '4临')
  assert.ok(view.who.portrait)
  assert.equal(view.core.find(stat => stat.label === '生命值').split, '基础 4,500 · 加成 1,936')
  assert.equal(view.core.find(stat => stat.label === '暴击率').value, '18.4%')
  assert.equal(view.core.find(stat => stat.label === '速度').value, '')
  assert.equal(view.soul.title, '折纸寄情')
  assert.equal(view.skills.length, 3)
  assert.equal(view.gear.length, 6)
  assert.equal(view.gear[4].title, '空槽位')
  assert.equal(view.gear[5].title, '星云伊欧')
  assert.equal(view.gear[1].set, '套装 #91004')
  assert.equal(makePanelView(profile, null, lore, icons).roster.length, 8)
})

test('兼容旧快照：保留明确零值和无法匹配的旧字段，未观测不等于空槽', () => {
  const stored = {
    uid: '10001', observedAt: rich.exported_at, characters: [{
      id: '101010', name: '涂山小玉', level: 20, fields: [
        { label: '临阶', value: '0' }, { label: '生命值', value: '0' },
        { label: '灵子实例 ID', value: '90071992547409931' }, { label: '旧版字段', value: '仍可读' }
      ]
    }]
  }
  const profile = validateProfile(stored, stored.uid)
  assert.deepEqual(profile.characters, stored.characters)
  const view = makePanelView(profile, profile.characters[0], lore, icons)
  assert.equal(view.who.rank, '0临')
  assert.equal(view.core[0].value, '0')
  assert.equal(view.soul.id, '实例 #90071992547409931')
  assert.ok(view.gear.every(item => item.title === '未观测'))
  assert.deepEqual(view.extras, [{ label: '旧版字段', value: '仍可读' }])
  const absent = structuredClone(rich)
  absent.characters[0].item = null
  const latest = fromExport(absent)
  assert.equal(makePanelView(latest, latest.characters[0], lore, icons).soul.title, '暂未装备灵子')
})
