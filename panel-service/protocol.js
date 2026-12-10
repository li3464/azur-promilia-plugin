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
const validLevel = value => Number.isInteger(value) && value >= 0 && value <= 999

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
    return { id: characterId, name: character.name, level: character.level, fields }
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
    if (v2) return { id: characterId, name: names[characterId] || '角色 ' + characterId, level: row.level, fields: [...fields, ...v2Fields(row, equipped.get(instance) || [])] }
    const essence = id(loadout?.soulEssenceId)
    if (essence && /[1-9]/.test(essence)) fields.push({ label: '灵子实例 ID', value: essence })
    const ornaments = Array.isArray(loadout?.ornamentIds) ? loadout.ornamentIds.map(id).filter(validUid) : []
    const pet = id(loadout?.petInstanceId)
    if (validUid(pet)) fields.push({ label: '奇波实例 ID', value: pet })
    for (const [index, ornament] of ornaments.entries()) {
      if (index >= 20) break
      fields.push({ label: '饰品实例 ID', value: ornament })
    }
    return { id: characterId, name: names[characterId] || '角色 ' + characterId, level: row?.level, fields }
  })
  return validateProfile({ uid, observedAt: input.exported_at ?? new Date().toISOString(),
    timeSource: input.exported_at == null ? 'sync' : 'export', characters }, uid)
}
