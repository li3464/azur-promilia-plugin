const themes = {
  风: '#66edc3', 火: '#ff956e', 水: '#55d4ff', 雷: '#bca2ff', 冰: '#9de5ff',
  光: '#ffe2a0', 暗: '#b19ae2', 木: '#9de19d', 地: '#eeb177', 无: '#adcae4'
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

// Public configuration IDs. The inventory instance ID is never used for catalog lookup.
// Sources: promilia.wiki/soulessence/{10121,10122}, promilia.wiki/pet/{500220,500313}.
const catalog = {
  soul: { 10121: '折纸寄情', 10122: '花之舞' },
  pet: { 500220: '星云伊欧', 500313: '绒心布里尼' }
}
const itemArt = {
  星云伊欧: 'https://promilia.wiki/media/cbt3-pet-cards/tex_pet_kibo_card_kibo_500220.webp'
}

function grade (row) {
  return row.rank ?? row.fields.find(field => field.label === '临阶')?.value
}

function identity (row, lore) {
  const element = lore?.elements?.[0] || '无'
  const rank = grade(row)
  return {
    name: row.name, level: row.level, element, accent: themes[element] || themes.无,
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
  return {
    label: row.key ? attributes[row.key]?.[0] || row.key : '属性 #' + row.id,
    icon: attributes[row.key]?.[1] || neutralIcon,
    value: displayNumber(row.value, row.unit),
    split: [
      row.base != null && '基础 ' + displayNumber(row.base, row.unit),
      row.bonus != null && '加成 ' + displayNumber(row.bonus, row.unit)
    ].filter(Boolean).join(' · '),
    scope: row.scope != null ? '模块 ' + row.scope : ''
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
  return { core, extra }
}

function itemView (item, type, slot, icons) {
  const label = type === 'soul' ? '灵子' : type === 'pet' ? '同行奇波' : slot
  const mark = type === 'soul' ? '灵' : type === 'pet' ? '奇' : '装'
  if (item === null) return { label, title: type === 'soul' ? '暂未装备灵子' : '空槽位', mark, muted: true, tags: [], entries: [] }
  if (!item) return { label, title: '未观测', mark, muted: true, tags: [], entries: [] }
  const name = catalog[type]?.[item.configId]
  const title = name || (item.configId ? label + ' #' + item.configId : label)
  const tags = [
    item.level != null && 'Lv.' + item.level,
    item.rank != null && '阶位 ' + item.rank,
    item.enhance != null && '+' + item.enhance,
    item.quality != null && '品质 ' + item.quality
  ].filter(Boolean)
  const entries = [
    ...(item.main || []).map(metric => ({ ...statLine(metric), tier: '主' })),
    ...(item.sub || []).map(metric => ({ ...statLine(metric), tier: '副' }))
  ]
  return {
    label, title, mark, tags, entries, image: icons[name] || itemArt[name],
    id: item.configId ? name ? '#' + item.configId : '' : item.instanceId ? '实例 #' + item.instanceId : '',
    quality: item.quality ?? '',
    set: item.setId ? '套装 #' + item.setId : '',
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
    uid: profile.uid,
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
    (item?.kind === 'weapon' ? '武器' : item?.kind === 'ornament' ? '饰品' : '装备') + ' ' + (item?.slot ?? (index + 1)), icons))
  const gear = Array.from({ length: 5 }, (_, index) => slots[index] || itemView(undefined, 'gear', '配装 ' + (index + 1), icons))
  gear.push(itemView(pet, 'pet', '', icons), ...slots.slice(5))
  return {
    uid: profile.uid, who, core, extra, soul: itemView(soul, 'soul', '', icons), gear,
    skills: (row.skills || []).map((skill, index) => ({
      id: skill.id, level: skill.level, badge: String(index + 1), scope: skill.scope != null ? '模块 ' + skill.scope : ''
    })),
    extras: row.fields.filter(field => !legacyKeys.has(field.label) &&
      !['临阶', '灵子', '装备', '灵子实例 ID', '奇波实例 ID', '饰品实例 ID'].includes(field.label))
  }
}
