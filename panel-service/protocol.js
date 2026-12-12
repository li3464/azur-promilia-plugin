export const validUid = value => typeof value === 'string' && /^[0-9]{1,24}$/.test(value) && /[1-9]/.test(value)
const id = value => typeof value === 'string' && /^\d{1,24}$/.test(value)
  ? value
  : Number.isSafeInteger(value) && value > 0 ? String(value) : undefined

const names = {
  101003: '寒悠悠', 101007: '芃芃', 101008: '佩佩', 101010: '涂山小玉', 101014: '兰香子',
  102001: '莉莉', 103002: '红宝石', 104001: '源千代', 107001: '西芙莉雅', 107002: '米砂',
  107003: '阿比', 108001: '忒拉拉', 108002: '璐璐卡', 108003: '米蒂', 108005: '卡塔露',
  109001: '末音', 109002: '夏儿', 111001: '法兰塔', 112001: '姬瑟贝露', 112002: '艾妮丝',
  199001: '星临者', 199002: '星临者', 199003: '诺诺', 199008: '枫糖'
}

export function panelUrl (value) {
  const url = new URL(value)
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))) {
    throw new Error('面板地址必须是 HTTPS 站点根地址，同机连接可使用 HTTP 回环地址。')
  }
  return url
}

const shortText = (value, size) => typeof value === 'string' && value.trim().length > 0 &&
  value.length <= size && !/[\u0000-\u001f\u007f]/.test(value)
const validGrade = value => Number.isInteger(value) && value >= 0 && value <= 6
const validLevel = value => Number.isInteger(value) && value >= 0 && value <= 999

// Player-panel subset of the public hero-loadout attribute table.
export const combatBases = {
  1: 'attack', 3: 'defense', 5: 'hp', 107: 'physical_penetration', 229: 'overlimit'
}
export const combatRatios = {
  7: 'crit_rate', 8: 'crit_damage', 21: 'damage_bonus', 23: 'healing_bonus',
  29: 'defense_penetration', 105: 'energy_recharge', 231: 'overlimit_crit',
  51: 'damage_neutral', 52: 'damage_fire', 53: 'damage_wind', 54: 'damage_earth',
  55: 'damage_wood', 56: 'damage_ice', 57: 'damage_water', 58: 'damage_thunder',
  59: 'damage_light', 60: 'damage_dark'
}
const statKeys = new Set([...Object.values(combatBases), ...Object.values(combatRatios), 'stagger', 'speed'])

const scaledBases = Object.keys(combatBases).map(Number)
const tripletBases = scaledBases.filter(code => code !== 107)
const combatIds = new Set([...scaledBases, ...Object.keys(combatRatios).map(Number), 230,
  ...tripletBases.map(code => code + 1000), ...tripletBases.map(code => code + 2000)])
const rounded = value => Number(value.toFixed(4))

function addCombatMetrics (totals, wrapper) {
  const attrs = wrapper?.attrs ?? wrapper
  if (!attrs || typeof attrs !== 'object') return
  const entries = Array.isArray(attrs) ? attrs
    : attrs.attr_id != null ? [attrs] : Object.entries(attrs).map(([attr_id, attr_val]) => ({ attr_id, attr_val }))
  for (const entry of entries) {
    const code = Number(id(entry?.attr_id ?? entry?.id))
    const value = numeric(entry?.attr_val ?? entry?.value ?? entry?.val)
    if (value !== undefined && combatIds.has(code)) totals.set(code, (totals.get(code) ?? 0) + Number(value))
  }
}

function summarizeCombat (totals) {
  const result = []
  for (const code of scaledBases) {
    const key = combatBases[code]
    const pctCode = code + 1000
    const flatCode = code + 2000
    const flat = totals.get(flatCode)
    if (!totals.has(code)) {
      if (flat !== undefined) result.push({ key, bonus: rounded(flat) })
      continue
    }
    const base = totals.get(code) / 10000
    const bonus = base * (totals.get(pctCode) ?? 0) / 10000 + (flat ?? 0)
    result.push({ key, value: rounded(base + bonus), base: rounded(base),
      bonus: totals.has(pctCode) || totals.has(flatCode) ? rounded(bonus) : undefined })
  }
  for (const [code, key] of Object.entries(combatRatios)) {
    if (totals.has(Number(code))) result.push({ key, value: rounded(totals.get(Number(code)) / 100), unit: '%' })
  }
  if (totals.has(230)) result.push({ key: 'stagger', value: rounded(totals.get(230) / 10000) })
  return result
}

export function combatAffix (code) {
  const number = Number(code)
  if (combatRatios[number]) return { key: combatRatios[number], divisor: 100, unit: '%' }
  if (combatBases[number]) return { key: combatBases[number], divisor: 10000 }
  if (tripletBases.includes(number - 1000)) return { key: combatBases[number - 1000], divisor: 100, unit: '%' }
  if (tripletBases.includes(number - 2000)) return { key: combatBases[number - 2000], divisor: 1 }
  if (number === 230) return { key: 'stagger', divisor: 10000 }
}
const statAliases = { atk: 'attack', def: 'defense' }
function numeric (value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'string' && /^-?\d{1,24}(?:\.\d{1,20})?(?:e[+-]?\d{1,3})?$/i.test(value) && Number.isFinite(Number(value))) return value
}

function put (target, key, value) {
  if (value !== undefined) target[key] = value
}

function observedNumber (input) {
  const value = input && typeof input === 'object' ? input : { value: input }
  const result = {}
  for (const key of ['value', 'base', 'bonus']) put(result, key, numeric(value[key]))
  if (value.unit === '%') result.unit = '%'
  return ['value', 'base', 'bonus'].some(key => Object.hasOwn(result, key)) ? result : undefined
}

function cleanStats (rows, limit = 96) {
  const result = []
  const seen = new Set()
  for (const row of Array.isArray(rows) ? rows.slice(0, 256) : []) {
    const metric = observedNumber(row)
    const key = statKeys.has(row?.key) ? row.key : undefined
    const attrId = id(row?.id)
    const codeType = row?.codeType === 0 ? '0' : id(row?.codeType)
    const module = row?.module === 0 ? '0' : id(row?.module)
    const subModule = row?.subModule === 0 ? '0' : id(row?.subModule)
    const scope = row?.scope === 0 ? '0' : id(row?.scope)
    if (!metric || (!key && !validUid(attrId))) continue
    const entry = { ...metric, ...(key ? { key } : { id: attrId }), ...(scope !== undefined ? { scope } : {}) }
    if (module !== undefined) entry.module = module
    if (subModule !== undefined) entry.subModule = subModule
    if (codeType !== undefined) entry.codeType = codeType
    if (row.origin === 'affix' || row.origin === 'info') entry.origin = row.origin
    const signature = JSON.stringify(entry)
    if (!seen.has(signature)) {
      result.push(entry)
      seen.add(signature)
    }
    if (result.length === limit) break
  }
  return result
}

function cleanSkills (rows) {
  const result = []
  const seen = new Set()
  for (const row of Array.isArray(rows) ? rows.slice(0, 128) : []) {
    const skill = id(row?.id)
    const slot = validLevel(row?.slot) && row.slot > 0 ? row.slot : undefined
    const scope = row?.scope === 0 ? '0' : id(row?.scope)
    if ((!validUid(skill) && slot === undefined) || !validLevel(row?.level)) continue
    const entry = { level: row.level }
    if (validUid(skill)) entry.id = skill
    put(entry, 'slot', slot)
    put(entry, 'scope', scope)
    const signature = JSON.stringify(entry)
    if (!seen.has(signature)) {
      result.push(entry)
      seen.add(signature)
    }
    if (result.length === 24) break
  }
  return result
}

const slotKinds = new Set(['weapon', 'equipment', 'ornament'])
const validFavor = value => Number.isInteger(value) && value >= 0 && value <= 99

function cleanItem (row, kind) {
  if (row === null) return null
  if (!row || typeof row !== 'object') return
  const result = {}
  for (const key of ['configId', 'instanceId', 'setId']) {
    const value = id(row[key])
    if (validUid(value)) result[key] = value
  }
  for (const key of ['level', 'rank', 'enhance', 'quality', 'slot', 'grade', 'advance']) {
    if (validLevel(row[key])) result[key] = row[key]
  }
  if (slotKinds.has(row.kind)) result.kind = row.kind
  if (kind === 'pet' && validFavor(row.favor)) result.favor = row.favor
  const main = cleanStats(row.main, 8)
  const sub = cleanStats(row.sub, 12)
  if (main.length) result.main = main
  if (sub.length) result.sub = sub
  return Object.keys(result).some(key => key !== 'kind' && key !== 'slot') ? result : undefined
}

function cleanPanel (row) {
  const result = {}
  if (validLevel(row.rank)) result.rank = row.rank
  if (validGrade(row.grade)) result.grade = row.grade
  if (validFavor(row.favorability)) result.favorability = row.favorability
  const stats = cleanStats(row.stats)
  if (stats.length) result.stats = stats
  const skills = cleanSkills(row.skills)
  if (skills.length) result.skills = skills
  put(result, 'soulEssence', cleanItem(row.soulEssence))
  put(result, 'pet', cleanItem(row.pet, 'pet'))
  if (Array.isArray(row.equipment)) {
    const equipment = row.equipment.slice(0, 16).map(cleanItem).filter(item => item !== undefined)
    if (equipment.length) result.equipment = equipment
  }
  return result
}

function rawStats (rows, scope, context = {}) {
  if (Array.isArray(rows?.attrs)) rows = rows.attrs
  if (rows?.attr_id != null || (rows?.key != null && rows.value != null)) rows = [rows]
  const source = Array.isArray(rows) ? rows.slice(0, 128) : Object.keys(rows || {}).slice(0, 128)
    .map(key => ({ ...(typeof rows[key] === 'object' ? rows[key] : { value: rows[key] }), key }))
  return source.map(row => {
    if (!row || typeof row !== 'object') return {}
    const key = statAliases[row.key] || row.key
    return {
      key, id: row.attr_id ?? row.id ?? row.key ?? row.type, scope, ...context,
      value: row.value ?? row.attr_val ?? row.attr_value ?? row.val, base: row.base ?? row.base_value,
      bonus: row.bonus ?? row.bonus_value, unit: row.unit
    }
  })
}

function rawSkills (rows, scope) {
  if (Array.isArray(rows?.skills)) rows = rows.skills
  const source = Array.isArray(rows) ? rows.slice(0, 64) : Object.keys(rows || {}).slice(0, 64)
    .map(key => ({ id: key, level: typeof rows[key] === 'object' ? rows[key]?.level : rows[key] }))
  return source.map(row => ({ id: row?.skill_id ?? row?.id, slot: row?.slot, level: row?.skill_level ?? row?.level ?? row?.lv, scope }))
}

function extractItem (item = {}, instanceId, kind, slot) {
  return cleanItem({
    instanceId: instanceId ?? item.index ?? item.guid ?? item.instance_id ?? item.item_guid,
    configId: item.item_id ?? item.config_id ?? item.itemid ?? (kind === 'ornament' ? item.id : undefined),
    level: item.level ?? item.lv, rank: item.rank, enhance: item.enhance_level,
    favor: item.favor_lv ?? item.favorability_level ?? item.favor,
    quality: item.quality ?? item.rarity, setId: item.set_id, slot, kind, grade: item.grade, advance: item.advance,
    main: rawStats(item.main_attrs ?? item.main_attr ?? item.attrs ?? item.attributes ?? [], undefined),
    sub: [
      ...rawStats(item.sub_attrs),
      ...(Array.isArray(item.affixes) ? item.affixes.slice(0, 24).map(row => ({
        id: row?.attr_id ?? row?.id, value: row?.val ?? row?.value, codeType: row?.type, origin: 'affix'
      })) : []),
      ...(Array.isArray(item.infos) ? item.infos.slice(0, 24).map(row => ({
        id: row?.key, key: row?.key, value: row?.val, codeType: row?.type, origin: 'info'
      })) : [])
    ]
  }, kind)
}

function instanceKey (row) {
  return id(row.index ?? row.guid ?? row.instance_id ?? row.item_guid ?? (row.item_id != null ? row.id : undefined))
}

function indexInstances (rows) {
  const result = new Map()
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || typeof row !== 'object') continue
    const key = instanceKey(row)
    if (validUid(key)) result.set(key, row)
  }
  return result
}

function joinedItem (reference, index, kind, slot) {
  if (reference === null || reference === 0 || reference === '0') return null
  const key = id(reference)
  return validUid(key) ? extractItem(index.get(key), key, kind, slot) : undefined
}

function makeStructuredPanel (row, loadout, related, v2, equipped) {
  const stats = []
  const skills = Array.isArray(row.system_skill_levels) ? row.system_skill_levels.slice(0, 24)
    .map((level, index) => ({ slot: index + 1, level })) : []
  if (v2) {
    for (const key of [...statKeys, ...Object.keys(statAliases)]) {
      const value = row[key] ?? row.attributes?.[key] ?? row.stats?.[key]
      const metric = observedNumber(value)
      if (metric) stats.push({ key: statAliases[key] || key, ...metric })
    }
    stats.push(...rawStats(row.attrs).filter(metric => statKeys.has(metric.key)))
    skills.push(...rawSkills(row.skills))
    if (Array.isArray(row.slots)) {
      for (const [index, entry] of row.slots.slice(0, 24).entries()) {
        if (Number.isInteger(entry)) skills.push({ slot: index + 1, level: entry })
        else if (entry) skills.push({ ...rawSkills([entry])[0], slot: entry.slot ?? index + 1 })
      }
    }
  }
  const totals = new Map()
  for (const entry of related.heroes.get(id(row.instance_id)) || []) {
    if (entry.hero_conf_id != null && id(entry.hero_conf_id) !== id(row.id)) continue
    const combat = entry.type === 1 || entry.type === '1'
    if (combat) addCombatMetrics(totals, entry.attrs)
    skills.push(...rawSkills(entry.skills, entry.type))
    for (const module of Array.isArray(entry.modules) ? entry.modules : []) {
      if (combat) addCombatMetrics(totals, module?.attrs)
      skills.push(...rawSkills(module?.skills, entry.type))
      for (const sub of Array.isArray(module?.sub_modules) ? module.sub_modules : []) {
        if (combat) addCombatMetrics(totals, sub?.attrs)
        skills.push(...rawSkills(sub?.skills, entry.type))
      }
    }
  }
  stats.unshift(...summarizeCombat(totals))
  const { items, wornSouls, ornaments, pets } = related
  const unit = id(row.instance_id)
  const soulRef = loadout?.soulEssenceId
  const worn = wornSouls.get(unit)
  const ownedSoul = worn?.find(item => instanceKey(item) === id(soulRef))
  const soulRow = items.get(id(soulRef))
  const owner = id(soulRow?.equipped_on)
  const matchingSoul = ownedSoul ? extractItem(ownedSoul)
    : owner && owner !== unit ? extractItem(undefined, id(soulRef)) : joinedItem(soulRef, items)
  const soul = matchingSoul === undefined && worn?.length === 1 ? extractItem(worn[0]) : matchingSoul
  const equipment = []
  if (Array.isArray(loadout?.ornamentIds)) {
    for (const [slot, reference] of loadout.ornamentIds.slice(0, 16).entries()) {
      const wearer = id(ornaments.get(id(reference))?.wear_hero)
      const item = wearer && validUid(wearer) && wearer !== unit && wearer !== id(row.id)
        ? extractItem(undefined, id(reference), 'ornament', slot + 1)
        : joinedItem(reference, ornaments, 'ornament', slot + 1)
      if (item !== undefined) equipment.push(item)
    }
  }
  if (v2) {
    const seen = new Set()
    const nested = Array.isArray(row.equipment) ? row.equipment.slice(0, 32) : []
    for (const [slot, item] of [...nested, ...equipped].entries()) {
      if (item === null && slot < nested.length) {
        equipment.push(null)
        continue
      }
      if (!item) continue
      const value = extractItem(item, undefined, item.kind === 'weapon' ? 'weapon' : 'equipment', item.slot)
      if (!value) continue
      const identity = value.instanceId || JSON.stringify(value)
      if (seen.has(identity)) continue
      seen.add(identity)
      equipment.push(value)
    }
  }
  return cleanPanel({
    rank: row.rank, grade: row.hero_grade ?? row.grade ?? row.constellation, stats, skills, equipment,
    favorability: row.favorability_level ?? row.favorability_lv ?? row.favorability ??
      row.native?.favorability_lv ?? row.favor_lv,
    soulEssence: v2 && Object.hasOwn(row, 'item')
      ? row.item === null ? null : row.item && extractItem(row.item)
      : soul,
    pet: joinedItem(loadout?.petInstanceId, pets, 'pet')
  })
}

export function validateProfile (input, uid) {
  if (!input || input.uid !== uid || !validUid(uid) || !Array.isArray(input.characters) ||
      input.characters.length < 1 || input.characters.length > 64) throw new Error('角色快照无效或 UID 不匹配。')
  const observed = typeof input.observedAt === 'string' &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(input.observedAt)
    ? Date.parse(input.observedAt)
    : NaN
  if (!Number.isFinite(observed) || observed > Date.now() + 60_000) throw new Error('导出时间无效或超前，请检查导出文件和系统时钟。')
  const unique = new Set()
  const characters = input.characters.map(character => {
    const characterId = id(character?.id)
    if (!characterId || !shortText(character.name, 40) ||
        !validLevel(character.level) || unique.has(characterId) ||
        !Array.isArray(character.fields) || character.fields.length > 24) throw new Error('角色记录无效或重复，请重新导出。')
    unique.add(characterId)
    const fields = character.fields.map(field => {
      if (!field || !shortText(field.label, 30) || !shortText(field.value, 100)) throw new Error('角色字段格式无效，请重新导出。')
      return { label: field.label, value: field.value }
    })
    return { id: characterId, name: character.name, level: character.level, fields, ...cleanPanel(character) }
  })
  return {
    uid, observedAt: new Date(observed).toISOString(), characters,
    ...(input.timeSource === 'sync' ? { timeSource: 'sync' } : {})
  }
}

export const maxExportBytes = 20 * 1024 * 1024

const stats = { hp: '生命值', attack: '攻击力', defense: '防御力', atk: '攻击', def: '防御', crit_rate: '暴击率', crit_damage: '暴击伤害' }
const numericFields = new Set(['临阶', ...Object.values(stats)])
const idFields = new Set(['灵子实例 ID', '奇波实例 ID', '饰品实例 ID'])
const itemFields = new Set(['灵子', '装备'])

export function importProfile (input) {
  const profile = validateProfile(input, input?.uid)
  for (const row of profile.characters) {
    row.name = names[row.id] || '角色 ' + row.id
    row.fields = row.fields.filter(({ label, value }) => {
      if (numericFields.has(label)) return /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value) && Number.isFinite(Number(value))
      if (idFields.has(label)) return validUid(value)
      return itemFields.has(label) && /^ID [0-9]{1,24}(?: · 等级 \d{1,3})?(?: · 强化 \d{1,3})?$/.test(value)
    })
  }
  return profile
}

function v2Fields (row, equipment) {
  const fields = []
  for (const [key, label] of Object.entries(stats)) {
    const value = row[key] ?? row.attributes?.[key] ?? row.stats?.[key]
    if (typeof value === 'number' && Number.isFinite(value)) fields.push({ label, value: String(value) })
  }
  const addItem = (item, label) => {
    const itemId = id(item?.item_id)
    if (!validUid(itemId)) return
    const parts = ['ID ' + itemId]
    if (validLevel(item.level)) parts.push('等级 ' + item.level)
    if (validLevel(item.enhance_level)) parts.push('强化 ' + item.enhance_level)
    fields.push({ label, value: parts.join(' · ') })
  }
  addItem(row.item, '灵子')
  const seen = new Set()
  for (const item of [...(Array.isArray(row.equipment) ? row.equipment : []), ...equipment]) {
    const key = JSON.stringify([id(item?.instance_id), id(item?.item_id), item?.level, item?.enhance_level])
    if (seen.has(key)) continue
    seen.add(key)
    if (fields.length >= 23) break
    addItem(item, '装备')
  }
  return fields
}

export function fromExport (input) {
  const uid = id(input?.account?.uid)
  const v2 = input?.schema_version === 2
  const arrays = ['items', 'gacha'].every(key => (v2 && input?.[key] === undefined) || Array.isArray(input?.[key]))
  if (!validUid(uid) || input?.format !== 'yoyo-data' || ![1, 2].includes(input.schema_version) ||
      !Array.isArray(input.characters) || !arrays) {
    throw new Error('导出文件缺少有效 UID、角色或协议必需字段，或不是 yoyo-data v1/v2。')
  }
  if (!input.characters.length || input.characters.length > 64) throw new Error('导出文件暂无角色或角色数量超限。')
  const equipped = new Map()
  if (v2 && Array.isArray(input.equipment)) {
    for (const item of input.equipment) {
      const owner = id(item?.equipped_on)
      if (!validUid(owner)) continue
      if (!equipped.has(owner)) equipped.set(owner, [])
      if (equipped.get(owner).length < 64) equipped.get(owner).push(item)
    }
  }
  const loadouts = input.promilia?.loadouts?.characters
  const heroes = new Map()
  const heroEntries = input.promilia?.coverage?.heroAttributes?.status === 'unobserved'
    ? [] : input.promilia?.heroAttributes?.characters
  for (const entry of Array.isArray(heroEntries) ? heroEntries.slice(0, 2048) : []) {
    const key = id(entry?.hero_guid)
    if (!validUid(key)) continue
    if (!heroes.has(key)) heroes.set(key, [])
    if (heroes.get(key).length < 24) heroes.get(key).push(entry)
  }
  const wornSouls = new Map()
  for (const item of input.items || []) {
    const who = id(item?.equipped_on)
    if (!validUid(who)) continue
    if (!wornSouls.has(who)) wornSouls.set(who, [])
    if (wornSouls.get(who).length < 2) wornSouls.get(who).push(item)
  }
  const related = {
    heroes, wornSouls, items: indexInstances(input.items), ornaments: indexInstances(input.promilia?.ornaments),
    pets: indexInstances(input.promilia?.petIndividuals)
  }
  const characters = input.characters.map(row => {
    const characterId = id(row?.id)
    const instance = id(row?.instance_id)
    if (!validUid(characterId) || !validLevel(row?.level) ||
        (row.instance_id != null && !id(row.instance_id)) ||
        (row.rank != null && !validLevel(row.rank))) throw new Error('导出文件中的角色 ID、实例 ID、等级或临阶无效。')
    const loadout = Array.isArray(loadouts) && instance
      ? loadouts.find(item => id(item?.characterInstanceId) === instance && id(item.characterId) === characterId)
      : undefined
    const fields = []
    if (validLevel(row?.rank)) fields.push({ label: '临阶', value: String(row.rank) })
    const worn = equipped.get(instance) || []
    const panel = makeStructuredPanel(row, loadout, related, v2, worn)
    if (v2) return { id: characterId, name: names[characterId] || '角色 ' + characterId, level: row.level, fields: [...fields, ...v2Fields(row, worn)], ...panel }
    const essence = id(loadout?.soulEssenceId)
    if (essence && /[1-9]/.test(essence)) fields.push({ label: '灵子实例 ID', value: essence })
    const ornaments = Array.isArray(loadout?.ornamentIds) ? loadout.ornamentIds.map(id).filter(validUid) : []
    const pet = id(loadout?.petInstanceId)
    if (validUid(pet)) fields.push({ label: '奇波实例 ID', value: pet })
    for (const [index, ornament] of ornaments.entries()) {
      if (index >= 20) break
      fields.push({ label: '饰品实例 ID', value: ornament })
    }
    return { id: characterId, name: names[characterId] || '角色 ' + characterId, level: row.level, fields, ...panel }
  })
  return validateProfile({ uid, observedAt: input.exported_at ?? new Date().toISOString(),
    timeSource: input.exported_at == null ? 'sync' : 'export', characters }, uid)
}
