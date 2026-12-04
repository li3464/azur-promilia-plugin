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

const shortText = (value, size) => typeof value === 'string' && value.trim().length > 0 &&
  value.length <= size && !/[\u0000-\u001f\u007f]/.test(value)
const validLevel = value => Number.isInteger(value) && value >= 0 && value <= 999

export function validateProfile (input, uid) {
  if (!input || input.uid !== uid || !validUid(uid) || !Array.isArray(input.characters) ||
      input.characters.length < 1 || input.characters.length > 64) throw new Error('Invalid profile or UID')
  const observed = Date.parse(input.observedAt)
  if (!Number.isFinite(observed) || observed > Date.now() + 60_000) throw new Error('Invalid observation time')
  const unique = new Set()
  const characters = input.characters.map(character => {
    const characterId = id(character?.id)
    if (!characterId || !shortText(character.name, 40) ||
        !validLevel(character.level) || unique.has(characterId) ||
        !Array.isArray(character.fields) || character.fields.length > 24) throw new Error('Invalid character')
    unique.add(characterId)
    const fields = character.fields.map(field => {
      if (!field || !shortText(field.label, 30) || !shortText(field.value, 100)) throw new Error('Invalid field')
      return { label: field.label, value: field.value }
    })
    return { id: characterId, name: character.name, level: character.level, fields }
  })
  return { uid, observedAt: new Date(observed).toISOString(), characters }
}

export function fromExport (input) {
  const uid = id(input?.account?.uid)
  if (!uid || input.format !== 'yoyo-data' || input.schema_version !== 1 ||
      !Array.isArray(input.characters) || !Array.isArray(input.items) || !Array.isArray(input.gacha)) {
    throw new Error('Expected a yoyo-data v1 game export')
  }
  const loadouts = input.promilia?.loadouts?.characters
  const characters = input.characters.map(row => {
    const characterId = id(row?.id)
    const instance = id(row?.instance_id)
    const loadout = Array.isArray(loadouts) && instance
      ? loadouts.find(item => id(item?.characterInstanceId) === instance)
      : undefined
    const fields = []
    if (validLevel(row?.rank)) fields.push({ label: '临阶', value: String(row.rank) })
    const essence = id(loadout?.soulEssenceId)
    if (essence && /[1-9]/.test(essence)) fields.push({ label: '灵子实例 ID', value: essence })
    const ornaments = Array.isArray(loadout?.ornamentIds) ? loadout.ornamentIds.map(id).filter(Boolean) : []
    if (ornaments.length) fields.push({ label: '饰品实例 ID', value: ornaments.slice(0, 4).join('、') })
    return { id: characterId, name: names[characterId] || '角色 ' + characterId, level: row?.level, fields }
  })
  return validateProfile({ uid, observedAt: input.exported_at ?? new Date().toISOString(), characters }, uid)
}
