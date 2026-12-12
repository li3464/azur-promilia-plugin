import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { fromExport, importProfile, validateProfile } from '../panel-service/protocol.js'
import { makePanelView } from '../src/panel-view.js'

const read = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'))
const rich = await read('./fixtures/yoyo-rich.json')
const v1 = await read('./fixtures/yoyo-v1.json')
const lore = new Map((await read('../data/characters.json')).map(character => [character.name, character]))
const { icons, builds } = await read('../data/wiki.json')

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
  assert.equal(panel.stats, undefined)
  assert.deepEqual(panel.skills.map(skill => skill.level), [7, 8])
  assert.doesNotMatch(JSON.stringify(profile), /PRIVATE|other-inventory/)
  assert.deepEqual(importProfile(profile), profile)
})

test('完整角色海报只展示真实观测，显示拆分、百分号、技能、配置名及六宫格', () => {
  const profile = fromExport(rich)
  const panel = profile.characters[0]
  const view = makePanelView(profile, panel, lore, icons)
  assert.equal(view.who.accent, '#78edc9')
  assert.equal(view.who.grade, '')
  assert.ok(view.who.portrait)
  assert.equal(view.core.find(stat => stat.label === '生命值').split, '基础 4,500 · 加成 1,936')
  assert.equal(view.core.find(stat => stat.label === '暴击率').value, '18.4%')
  assert.ok(!view.core.some(stat => stat.label === '速度'))
  assert.equal(view.soul.title, '折纸寄情')
  assert.equal(view.skills.length, 5)
  assert.equal(view.gear.length, 6)
  assert.equal(view.gear[4].title, '空槽位')
  assert.equal(view.gear[5].title, '星云伊欧')
  assert.equal(view.gear[1].set, undefined)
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
  assert.equal(view.who.grade, '')
  assert.equal(view.core[0].value, '0')
  assert.equal(view.soul.caption, '已装备 · 详情待同步')
  assert.equal(view.soul.id, undefined)
  assert.ok(view.gear.every(item => item.muted))
  assert.equal(view.extras, undefined)
  const absent = structuredClone(rich)
  absent.characters[0].item = null
  const latest = fromExport(absent)
  assert.equal(makePanelView(latest, latest.characters[0], lore, icons).soul.title, '暂未装备灵子')
})

const stars = await read('./fixtures/yoyo-v1-panel.json')
const catalog = await read('../data/panel-catalog.json')

test('星图真实字段形状：index 关联正确角色，五槽配置与词条、技能、原始模块完整保留', () => {
  const input = structuredClone(stars)
  input.items.push({ index: input.items[0].index, item_id: 10122, equipped_on: input.characters[1].instance_id })
  const snapshot = fromExport(input)
  const ruby = snapshot.characters[0]
  const rubyView = makePanelView(snapshot, ruby, lore, icons)
  assert.equal(ruby.soulEssence.configId, '10001')
  assert.equal(ruby.soulEssence.advance, 2)
  assert.deepEqual(ruby.equipment.map(item => item.configId), input.promilia.ornaments.slice(0, 5).map(row => String(row.id)))
  assert.equal(ruby.equipment[0].grade, 3)
  assert.deepEqual(ruby.equipment[0].sub[0], { id: '901', value: '812', codeType: '1', origin: 'affix' })
  assert.deepEqual(ruby.equipment[0].sub.find(metric => metric.origin === 'info'), { id: '3', value: '0', codeType: '1', origin: 'info' })
  assert.deepEqual(ruby.skills.map(skill => [skill.slot, skill.level]), [[1, 6], [2, 10], [3, 8], [4, 5], [5, 4], [6, 9]])
  const stat = key => ruby.stats.find(metric => metric.key === key)
  assert.deepEqual(stat('hp'), { key: 'hp', value: '7240', base: '6000', bonus: '1240' })
  assert.deepEqual(stat('attack'), { key: 'attack', value: '1505', base: '1100', bonus: '405' })
  assert.deepEqual(stat('defense'), { key: 'defense', value: '600', base: '500', bonus: '100' })
  assert.deepEqual(stat('overlimit'), { key: 'overlimit', value: '220', base: '175', bonus: '45' })
  for (const [key, value] of Object.entries({ crit_rate: '13', crit_damage: '150', damage_fire: '8.25',
    energy_recharge: '6.25', healing_bonus: '0', stagger: '560', physical_penetration: '45' })) {
    assert.equal(stat(key).value, value)
  }
  assert.ok(ruby.stats.every(metric => metric.key && !metric.id))
  assert.equal(rubyView.core[0].value, '7,240')
  assert.equal(rubyView.core[0].bonus, '+1,240')
  assert.equal(rubyView.core.find(metric => metric.label === '火属性伤害增幅').value, '8.3%')
  assert.equal(rubyView.gear[0].entries.find(metric => metric.label === '暴击率').value, '12.5%')
  assert.equal(rubyView.skills.length, 5)
  assert.ok(rubyView.sets.every(line => !line.includes('×1')))
  assert.equal(rubyView.hasStats, true)
  assert.equal(rubyView.gear[5].title, '炎晶甲')
  assert.match(rubyView.gear[5].image, /^https:/)
  assert.deepEqual(rubyView.gear.slice(0, 5).map(item => item.label), ['武器', '上装', '下装', '耳环', '戒指'])
  assert.ok(rubyView.gear.slice(0, 5).every(item => item.image && !item.title.includes('#')))
  assert.ok(rubyView.skills.every(skill => skill.image && skill.name))
  assert.deepEqual(importProfile(snapshot), snapshot)
  delete input.promilia.heroAttributes
  input.promilia.export_revision = 2
  const oldView = makePanelView(snapshot, { ...ruby, stats: [{ id: '5', value: '60000000', scope: '1' }] }, lore, icons)
  assert.equal(oldView.hasStats, false)
  const noSets = makePanelView(snapshot, { ...ruby, equipment: ruby.equipment.slice(0, 2) }, lore, icons)
  assert.deepEqual(noSets.sets, [])
  const setGear = ruby.equipment[1]
  const fourPieces = Array.from({ length: 4 }, (_, index) => ({ ...setGear, slot: index + 1 }))
  const fourSet = makePanelView(snapshot, { ...ruby, equipment: fourPieces }, lore, icons)
  assert.match(fourSet.sets[0], /×4.*2 件.*4 件/)
  const older = fromExport(input)
  assert.equal(older.characters[0].stats, undefined)
  assert.equal(older.characters[0].skills[1].level, 10)
})

test('BWIKI 离线图鉴为首发角色提供五个技能及图标，并能匹配真实配装配置', () => {
  assert.equal(Object.keys(catalog.skills).length, 22)
  assert.ok(Object.values(catalog.skills).every(role => role.slots.length === 5 && role.slots.every(skill => skill.image)))
  assert.ok(Object.keys(catalog.soul).length >= 70)
  assert.ok(Object.keys(catalog.gear).length >= 140)
  assert.ok(Object.keys(catalog.pet).length >= 200)
  assert.equal(catalog.pet['500140'].name, '炎晶甲')
  assert.match(catalog.pet['500140'].image, /^https:/)
})

test('稀疏面板保留槽位和角标，完整面板仅隐藏已经显示的角标信息', () => {
  const profile = fromExport(stars)
  const ruby = profile.characters[0]
  const row = { ...ruby, stats: [],
    soulEssence: { instanceId: '75' },
    equipment: [{ slot: 1, instanceId: '157', level: 0, quality: 4 },
      { slot: 2, level: 60, enhance: 8 }]
  }
  const sparse = makePanelView(profile, row, lore, icons)
  assert.equal(sparse.hasStats, false)
  assert.deepEqual(sparse.sets, [])
  assert.equal(sparse.soul.caption, '已装备 · 详情待同步')
  assert.equal(sparse.soul.image, undefined)
  assert.equal(sparse.soul.entries.length + sparse.soul.effect.length, 0)
  assert.deepEqual(sparse.gear.map(item => item.label), ['武器', '上装', '下装', '耳环', '戒指', '同行奇波'])
  assert.equal(sparse.gear[0].title, '武器')
  assert.equal(sparse.gear[0].badge, 'Lv.0')
  assert.deepEqual(sparse.gear[0].tags, ['史诗'])
  assert.equal(sparse.gear[1].badge, '+8')
  assert.deepEqual(sparse.gear[1].tags, ['Lv.60'])
  assert.equal(sparse.gear[5].badge, 'Lv.52')
  assert.ok(!sparse.gear[5].tags.includes('Lv.52'))
  assert.doesNotMatch(JSON.stringify([sparse.soul, ...sparse.gear]), /#75|#157|#500140/)
  const full = makePanelView(profile, ruby, lore, icons)
  assert.ok(full.hasStats && full.sets.some(line => line.includes('2 件')))
  assert.ok(full.soul.image && full.soul.entries.length && full.soul.effect.length)
  assert.ok(full.gear[0].entries.length)
})

test('破韧值原始缩放、面板精度及显式定弦与突破档位独立', () => {
  const input = structuredClone(stars)
  const ruby = input.characters[0]
  ruby.hero_grade = 2
  input.promilia.ornaments[0].affixes.push({ type: 1, id: 230, val: 5600000 })
  const profile = fromExport(input)
  const row = profile.characters[0]
  assert.equal(row.rank, 6)
  assert.equal(row.grade, 2)
  row.stats = [
    { key: 'hp', value: '6179.2144', base: '5310.2144', bonus: '869' },
    { key: 'attack', value: '1530.3918', base: '1116.7198', bonus: '413.672' },
    { key: 'overlimit', value: '284.42', base: '244.42', bonus: '40' },
    { key: 'crit_rate', value: '5', unit: '%' },
    { key: 'energy_recharge', value: '4.75', unit: '%' },
    row.stats.find(metric => metric.key === 'stagger')
  ]
  const view = makePanelView(profile, row, lore, icons)
  const label = name => view.core.find(metric => metric.label === name)
  assert.equal(label('生命值').value, '6,179')
  assert.equal(label('生命值').bonus, '+869')
  assert.equal(label('攻击力').base, '1,117')
  assert.equal(label('攻击力').bonus, '+413')
  assert.equal(label('超限强度').value, '284')
  assert.equal(label('超限强度').split, '')
  assert.equal(label('暴击率').value, '5.0%')
  assert.equal(label('能量回复').value, '4.8%')
  assert.equal(label('破韧值').value, '560')
  assert.equal(view.gear[0].entries.find(metric => metric.label === '破韧值').value, '560')
  assert.equal(view.who.grade, '2弦')
  assert.deepEqual(view.nodes.map(node => node.active), [true, true, false, false, false, false])
  assert.equal(new Set(view.nodes.map(node => node.path)).size, 6)
  delete ruby.hero_grade
  const legacy = fromExport(input)
  const unknown = makePanelView(legacy, legacy.characters[0], lore, icons)
  assert.equal(unknown.who.grade, '')
  assert.ok(unknown.nodes.every(node => !node.active))
  assert.deepEqual(makePanelView(legacy, null, lore, icons).roster.slice(0, 2).map(member => member.grade), ['', '3弦'])
  const v2 = structuredClone(rich)
  Object.assign(v2.characters[0], { stagger: 560, hero_grade: 0 })
  const direct = fromExport(v2).characters[0]
  assert.equal(direct.stats.find(metric => metric.key === 'stagger').value, '560')
  assert.equal(direct.grade, 0)
})

test('好感与奇波亲密度保留零值、字段优先级和缺失状态，旧快照可直接读取', () => {
  const input = structuredClone(stars)
  const profile = fromExport(input)
  const [ruby, xiaoyu] = profile.characters
  assert.equal(Object.hasOwn(ruby, 'favorability'), false)
  assert.equal(xiaoyu.favorability, 8)
  assert.equal(ruby.pet.favor, 6)
  assert.equal(Object.hasOwn(xiaoyu.pet, 'favor'), false)
  const view = makePanelView(profile, ruby, lore, icons, builds)
  assert.equal(view.who.favorText, '好感 未导出')
  assert.equal(view.gear[5].tags.filter(tag => tag === '亲密 Lv.6').length, 1)
  assert.ok(!view.gear[5].tags.includes(view.gear[5].badge))
  assert.deepEqual(importProfile(profile), profile)
  const v2 = structuredClone(rich)
  const row = v2.characters[0]
  Object.assign(row, { native: { favorability_lv: 9, secret: 'private' }, favor_lv: 4 })
  assert.equal(fromExport(v2).characters[0].favorability, 9)
  for (const [key, value] of [['favorability', 7], ['favorability_lv', 99], ['favorability_level', 0]]) {
    row[key] = value
    assert.equal(fromExport(v2).characters[0].favorability, value)
  }
  assert.doesNotMatch(JSON.stringify(fromExport(v2)), /private/)
  for (const invalid of [-1, 100, 1.5, '8']) {
    input.characters[0].favorability_level = invalid
    input.promilia.petIndividuals[0].favor_lv = invalid
    const current = fromExport(input).characters[0]
    assert.equal(current.favorability, undefined)
    assert.equal(current.pet.favor, undefined)
  }
})

test('22 名角色档案均有元素、职业、星级与定位，技能区仅渲染一份档案', async () => {
  const profile = fromExport(stars)
  assert.equal(lore.size, 22)
  for (const name of lore.keys()) {
    const { who } = makePanelView(profile, { name, fields: [] }, lore, icons, builds)
    assert.ok(who.role && who.elements && who.stars && who.subtitle?.trim(), name)
  }
  const [ruby, xiaoyu] = profile.characters.map(row => makePanelView(profile, row, lore, icons, builds).who)
  assert.equal(ruby.subtitle, '火队主攻')
  assert.equal(xiaoyu.subtitle, '风光超限 · 站场主攻')
  assert.equal(xiaoyu.favorText, '好感 Lv.8')
  const template = await readFile(new URL('../resources/card.html', import.meta.url), 'utf8')
  for (const key of ['elements', 'role', 'stars', 'subtitle', 'favorText']) {
    assert.equal(template.split('{{player.who.' + key + '}}').length - 1, 1)
  }
})
