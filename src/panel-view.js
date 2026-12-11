import { readFileSync } from 'node:fs'

const themes = {
  风: ['#78edc9', '#1d6662', '#154b4d', '#0e333c'],
  火: ['#ffb789', '#7a2736', '#521d2d', '#2c131f'],
  水: ['#73dbfa', '#216b93', '#164e71', '#0d304d'],
  雷: ['#d7beff', '#634392', '#483169', '#28223f'],
  冰: ['#bcf1ff', '#406e91', '#285672', '#192f4e'],
  光: ['#ffe9a8', '#886538', '#655031', '#352d2a'],
  暗: ['#dfb4f5', '#614475', '#492e5b', '#291d39'],
  木: ['#d3ee9f', '#446e3c', '#315632', '#25372b'],
  地: ['#ffcf92', '#895d39', '#67432e', '#3d2a27'],
  无: ['#cbe3f9', '#435f7b', '#334b63', '#233249']
}

function palette (element) {
  const [accent, top, mid, base] = themes[element] || themes.无
  return { accent, top, mid, base }
}


const attributes = {
  hp: ['生命值', 'M12 20s-8-4.7-8-10a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 5.3-8 10-8 10Z'],
  attack: ['攻击力', 'M4 20l6-6m-6 1 5 5M8 12 18 3l3 0v3L11 16Z'],
  defense: ['防御力', 'M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6Z'],
  speed: ['速度', 'm13 2-9 12h7l-1 8 10-12h-7Z'],
  crit_rate: ['暴击率', 'M12 3v5m0 8v5M3 12h5m8 0h5m-5-4 3-3M5 19l3-3m8 0 3 3M5 5l3 3'],
  crit_damage: ['暴击伤害', 'm12 2 2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4Z'],
  energy_recharge: ['能量回复', 'M20 9A8 8 0 1 0 21 14m-6-5h5V4']
}
const neutralIcon = 'M12 3 21 12 12 21 3 12Z'
const legacyKeys = new Map([
  ...Object.entries(attributes).map(([key, [label]]) => [label, key]),
  ['攻击', 'attack'], ['防御', 'defense']
])

const catalog = JSON.parse(readFileSync(new URL('../data/panel-catalog.json', import.meta.url), 'utf8'))
const equipmentSlots = ['武器', '上装', '下装', '耳环', '戒指']
const skillTypes = ['普攻', '星鸣', '星决', '星携', '星赐']
const glyphs = [
  'M4 20l6-6m-6 1 5 5M8 12 18 3l3 0v3L11 16Z',
  'M4 7l4-3 3 3h2l3-3 4 3-3 5v7H7v-7Z',
  'M7 4h10l2 16h-5l-2-9-2 9H5Z',
  'M10 3a3 3 0 0 0-3 3c0 5 9 5 9 10a4 4 0 0 1-8 0',
  'M17 15a5 5 0 1 1-10 0 5 5 0 1 1 10 0Z M9 7l3-4 3 4-3 3Z'
]
function catalogRecord (type, configId) {
  return catalog[type]?.[configId] || {}
}

function grade (row) {
  return row.rank ?? row.fields.find(field => field.label === '临阶')?.value
}

function identity (row, lore) {
  const element = lore?.elements?.[0] || '无'
  const rank = grade(row)
  return {
    name: row.name, level: row.level, element, accent: palette(element).accent,
    rank: rank == null ? '' : rank + '临', portrait: lore?.portrait,
    role: lore?.role, stars: lore?.rarity, elements: lore?.elements?.join(' / ')
  }
}

function displayNumber (raw, unit = '') {
  if (raw == null) return ''
  const str = String(raw)
  const formatted = str.replace(/^-?\d+(?=\.|$)/, digits => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ','))
  return formatted + (unit || '')
}

function statLine (row) {
  const section = row.origin || 'hero'
  const known = catalog.attributes?.[section]?.[row.id]
  const label = attributes[row.key]?.[0] || known?.name ||
    (section === 'affix' ? '词条' : section === 'info' ? '信息' : '属性') + ' #' + (row.id ?? '—')
  const value = raw => {
    if (raw == null) return ''
    if (known?.divisor) return displayNumber(Number(raw) / known.divisor, known.unit || row.unit)
    return displayNumber(raw, row.unit || known?.unit)
  }
  const base = value(row.base)
  const bonus = value(row.bonus)
  const scope = [row.scope != null && '类型 ' + row.scope, row.module != null && '模块 ' + row.module,
    row.subModule != null && '子模块 ' + row.subModule, row.codeType != null && '类型 ' + row.codeType].filter(Boolean).join(' · ')
  return {
    label, icon: attributes[row.key]?.[1] || neutralIcon,
    value: value(row.value), base, bonus: bonus && (bonus.startsWith('-') ? bonus : '+' + bonus),
    split: [base && '基础 ' + base, bonus && '加成 ' + bonus].filter(Boolean).join(' · '), scope
  }
}

function observedStats (row) {
  const legacy = row.fields.filter(field => legacyKeys.has(field.label)).map(field => ({
    key: legacyKeys.get(field.label), value: field.value
  }))
  const provided = row.stats || []
  const core = Object.entries(attributes).map(([key, [label, icon]]) => {
    const fromSnapshot = provided.find(metric => metric.key === key && metric.scope == null) || legacy.find(metric => metric.key === key)
    return fromSnapshot ? statLine(fromSnapshot) : { label, icon, value: '', split: '' }
  })
  const extra = provided.filter(metric => !metric.key || metric.scope != null).map(statLine)
  if (extra.length && core.every(line => !line.value && !line.split)) {
    // Raw module IDs still convey observed data. Mixed modules are not summed or relabeled as totals.
    const sample = extra.slice(0, 7)
    return { core: sample, extra: extra.slice(7) }
  }
  return { core, extra }
}

function itemView (item, type, slot, icons) {
  const label = type === 'soul' ? '灵子' : type === 'pet' ? '同行奇波' : slot
  const base = { label, mark: type === 'soul' ? '灵' : '✧', glyph: glyphs[equipmentSlots.indexOf(slot)] || neutralIcon,
    effect: [], tags: [], entries: [] }
  if (item === null) return { ...base, title: type === 'soul' ? '暂未装备灵子' : '空槽位', muted: true }
  if (!item) return { ...base, title: '未观测', muted: true }
  const data = catalogRecord(type, item.configId)
  const name = data.name
  const title = name || (item.configId ? label + ' #' + item.configId : label)
  const tags = [
    item.level != null && 'Lv.' + item.level,
    item.rank != null && '阶位 ' + item.rank,
    item.advance != null && '叠影 ' + item.advance,
    item.grade != null && '星阶 ' + item.grade,
    item.enhance != null && '+' + item.enhance,
    item.quality != null && ((type === 'gear' && catalog.qualities?.[item.quality]) || '品质 ' + item.quality),
    data.element,
    data.rarity
  ].filter(Boolean)
  const entries = [
    ...(item.main || []).map(metric => ({ ...statLine(metric), tier: '主' })),
    ...(item.sub || []).map(metric => ({ ...statLine(metric), tier: '副' }))
  ]
  if (type === 'soul' && !entries.length && item.level >= 1 && item.level <= 100 && data.base) {
    for (const key of ['hp', 'attack', 'defense']) {
      const start = data.base['1']?.[key]
      const end = data.base['100']?.[key]
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue
      const value = Math.round(start + (end - start) * (item.level - 1) / 99)
      entries.push({ ...statLine({ key, value }), label: attributes[key][0] + ' · 图鉴估算' })
    }
  }
  if (type === 'gear' && !item.main?.length) {
    for (const metric of data.main || []) {
      if (metric.initial == null || metric.max == null) continue
      const unit = metric.unit || ''
      const value = displayNumber(metric.initial, unit) + '–' + displayNumber(metric.max, unit)
      entries.unshift({ label: metric.name + ' · 图鉴范围', value, tier: '参考' })
    }
  }
  const passive = data.passive && '图鉴初始效果' + (data.version ? '（' + data.version + '）' : '') + ' · ' + data.passive
  return {
    ...base, title, tags, entries, image: data.image || icons[name],
    effect: passive ? passive.split(/(\d+(?:\.\d+)?%?)/).map((text, index) => ({text, numeric: index % 2 === 1})) : [],
    id: item.configId ? name ? '#' + item.configId : '' : item.instanceId ? '实例 #' + item.instanceId : '',
    badge: item.enhance != null ? '+' + item.enhance : item.level != null ? 'Lv.' + item.level : '',
    quality: item.quality ?? '',
    set: data.set || (item.setId ? '套装 #' + item.setId : ''),
    setName: data.set,
    caption: !name && !tags.length && !entries.length ? '仅观测到装备标识' : ''
  }
}

function legacyItem (fields, label, kind) {
  const entry = fields.find(field => field.label === label + '实例 ID')
  if (entry) return { instanceId: entry.value, kind }
  const old = fields.find(field => field.label === label)
  return old && oldItem(old.value, kind)
}

function oldItem (value, kind) {
  const parsed = /^ID (\d{1,24})(?: · 等级 (\d+))?(?: · 强化 (\d+))?$/.exec(value)
  if (!parsed) return
  return {
    configId: parsed[1], kind,
    ...(parsed[2] !== undefined ? { level: Number(parsed[2]) } : {}),
    ...(parsed[3] !== undefined ? { enhance: Number(parsed[3]) } : {})
  }
}

export function makePanelView (profile, row, charactersByName, icons) {
  if (!row) return {
    uid: profile.uid, theme: palette('风'),
    roster: profile.characters.map(character => identity(character, charactersByName.get(character.name)))
  }
  const who = identity(row, charactersByName.get(row.name))
  const { core, extra } = observedStats(row)
  const soul = Object.hasOwn(row, 'soulEssence') ? row.soulEssence : legacyItem(row.fields, '灵子')
  const pet = Object.hasOwn(row, 'pet') ? row.pet : legacyItem(row.fields, '奇波')
  const equipment = row.equipment || row.fields.flatMap(field => {
    if (field.label === '饰品实例 ID') {
      return field.value.split('、').filter(value => /^\d{1,24}$/.test(value))
        .map(instanceId => ({ instanceId, kind: 'ornament' }))
    }
    const value = field.label === '装备' ? oldItem(field.value, 'equipment') : undefined
    return value ? [value] : []
  })
  const slots = equipment.map((item, index) => itemView(item, 'gear',
    equipmentSlots[(item?.slot ?? (index + 1)) - 1] || '配装 ' + (index + 1), icons))
  const petView = itemView(pet, 'pet', '', icons)
  const gear = equipmentSlots.map(slot => slots.find(item => item.label === slot) || itemView(undefined, 'gear', slot, icons))
  gear.push(petView, ...slots.filter(item => !equipmentSlots.includes(item.label)))
  const counts = new Map()
  for (const item of slots) if (item.setName) counts.set(item.setName, (counts.get(item.setName) || 0) + 1)
  const sets = [...counts].map(([name, count]) => {
    const effects = catalog.sets?.[name]
    const active = [2,4].filter(size => count >= size && effects?.[size]).map(size => size + ' 件：' + effects[size])
    return name + ' ×' + count + (active.length ? ' · ' + active.join(' / ') : '')
  })
  const knownSkills = catalog.skills?.[row.id]?.slots || []
  const skills = skillTypes.map((label, index) => {
    const known = knownSkills.find(skill => skill.slot === index + 1)
    const observed = row.skills?.find(skill => skill.slot === index + 1)
    return { label, level: observed?.level ?? '—', name: known?.name || '', image: known?.image }
  })
  for (const skill of row.skills || []) {
    if (!skill.slot || skill.slot > 5) skills.push({ label: '已观测', level: skill.level, name: skill.id ? '#' + skill.id : '槽 ' + skill.slot })
  }
  const time = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).format(new Date(profile.observedAt)).replace(/\//g, '-')
  const rank = grade(row)
  return {
    uid: profile.uid, who, theme: palette(who.element), shortTime: time, core, extra,
    nodes: [...Array(6)].map((_, index) => ({ index: index + 1, active: rank != null && Number(rank) > index })),
    soul: itemView(soul, 'soul', '', icons), gear, pet: petView, sets, worn: equipment.filter(Boolean).length, skills,
    extras: row.fields.filter(field => !legacyKeys.has(field.label) &&
      !['临阶', '灵子', '装备', '灵子实例 ID', '奇波实例 ID', '饰品实例 ID'].includes(field.label))
  }
}
