import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { panelUrl, validUid, validateProfile } from '../panel-service/protocol.js?panel=2'

const pluginName = basename(fileURLToPath(new URL('../', import.meta.url)))
const characters = JSON.parse(readFileSync(new URL('../data/characters.json', import.meta.url), 'utf8'))
const { builds, icons = {} } = JSON.parse(readFileSync(new URL('../data/wiki.json', import.meta.url), 'utf8'))
const charactersByName = new Map(characters.map(character => [character.name, character]))
const equipmentCategories = { weapons: '武器', spirits: '灵子', equipment: '装备' }
const wiki = 'https://wiki.biligame.com/ap/'
const listPage = wiki + encodeURIComponent('角色图鉴')
const guidePage = wiki + encodeURIComponent('攻略')

const help = '^#?星原\\s*(?:帮助)?$'
const roster = '^#?星原\\s*(?:角色列表|角色图鉴)$'
const query = '^#?星原\\s*(.{1,50}?)\\s*(图鉴|攻略)$'
export const commands = [help, roster, query]

const lookup = new Map(characters.flatMap(character =>
  [character.name, ...character.aliases].map(name => [name, character])
))

const helpEntries = [
  { title: '角色列表', command: '#星原角色列表' },
  { title: '角色图鉴', command: '#星原涂山小玉图鉴' },
  { title: '角色攻略', command: '#星原小玉攻略' },
  { title: '绑定游戏 UID', command: '#星原绑定UID 123456789' },
  { title: '解绑游戏 UID', command: '#星原解绑UID' },
  { title: '查看已同步角色', command: '#星原面板' },
  { title: '查询角色面板', command: '#星原小玉面板' },
  { title: '插件更新 · 机器人主人', command: '#星原更新' }
]
const guideNote = '攻略可能基于旧版本，请以游戏内数据为准。'

function teamMembers (team, character) {
  return team.members.map(name => {
    const member = charactersByName.get(name)
    return { name, role: member.role, detail: member.elements.join(' / '), lead: name === character.name, image: member.portrait }
  })
}

function buildGuide (character, options) {
  return {
    subtitle: options.subtitle,
    overview: options.summary,
    team: teamMembers(options.teams[0], character),
    teamNote: options.teams[0].detail,
    steps: options.steps,
    sourceLabel: options.note
  }
}

function createCard (kind, heading, details) {
  // Miao-Yunzai's file URL treats percent signs in screenshot filenames as escapes.
  // Keep title safe for the saveId construction in older running plugin versions, too.
  const title = createHash('sha256').update(heading).digest('hex').slice(0, 12)
  return { kind, title, heading, ...details }
}

async function accountReply (event) {
  const message = event.msg.normalize('NFKC').trim()
  const bind = /^#?星原\s*绑定\s*(?:uid\s*)?(.*)$/i.exec(message)
  const unbind = /^#?星原\s*解绑(?:\s*uid)?$/i.test(message)
  const panel = /^#?星原\s*(.{0,50}?)\s*面板$/.exec(message)
  if (!(bind || unbind || panel)) return
  const owner = String(event.user_id ?? '')
  const redis = globalThis.redis
  if (!/^[0-9]{1,24}$/.test(owner) || !redis) return { text: '星原账号存储暂不可用。' }
  const key = 'azur-promilia:account:' + owner
  let uid
  try {
    if (bind) {
      uid = bind[1].trim()
      if (!validUid(uid)) return { text: '请发送 #星原绑定UID 后加游戏里的数字 UID。' }
      await redis.hSet(key, 'uid', uid)
      return { text: '已绑定星原 UID ' + uid + '。' }
    }
    if (unbind) {
      await redis.del(key)
      return { text: '已解除绑定。' }
    }
    uid = await redis.hGet(key, 'uid')
  } catch {
    return { text: '星原账号存储暂不可用，请稍后再试。' }
  }

  const { AZUR_PANEL_URL, AZUR_PANEL_READ_TOKEN } = process.env
  if (!AZUR_PANEL_URL || !AZUR_PANEL_READ_TOKEN) {
    return { text: '这台机器人还没有配置星原面板服务，请联系管理员。' }
  }
  if (!uid) return { text: '请先发送 #星原绑定UID 你的游戏UID。' }
  if (!validUid(uid)) return { text: '绑定的 UID 无效，请重新绑定。' }
  let base
  try {
    base = panelUrl(AZUR_PANEL_URL)
  } catch {
    return { text: '星原面板服务地址配置有误，请联系管理员。' }
  }

  let response
  try {
    response = await fetch(new URL('/v1/profiles/' + uid, base), {
      headers: { authorization: 'Bearer ' + AZUR_PANEL_READ_TOKEN },
      redirect: 'error',
      signal: AbortSignal.timeout(8000)
    })
  } catch {
    return { text: '暂时连不上星原面板服务，请稍后再试。' }
  }
  if (response.status === 401 || response.status === 403) {
    return { text: '星原面板服务鉴权失败，请联系管理员检查读取令牌。' }
  }
  if (response.status === 404) return { text: '这个 UID 暂无已同步的角色面板，请先同步星图导出文件。' }
  if (!response.ok) return { text: '星原面板服务暂时不可用，请稍后再试。' }

  let profile
  try {
    const data = await response.json()
    if (validUid(data?.uid) && data.uid !== uid) return { text: '面板快照的 UID 与绑定不一致，请联系管理员。' }
    profile = validateProfile(data, uid)
  } catch {
    return { text: '星原面板快照格式异常，请重新同步或联系管理员。' }
  }

  const queryName = panel[1].trim()
  const name = lookup.get(queryName)?.name || queryName
  const row = profile.characters.find(character => character.name === name)
  if (queryName && !row) return { text: '最新快照中没有这个角色。已同步：' + profile.characters.map(character => character.name).join('、') }
  const entries = row
    ? [{ title: '等级', command: String(row.level) },
      ...row.fields.map(field => ({ title: field.label, command: field.value }))]
    : profile.characters.map(character => ({ title: character.name, command: character.level + ' 级' }))
  const time = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'short'
  }).format(new Date(profile.observedAt))
  const note = (profile.timeSource === 'sync' ? '同步时间' : '快照时间') + ' · ' + time + '（北京时间）'
  const hint = row ? '仅展示快照已有字段，缺失属性未观测。' : '发送 #星原角色名面板 查看详情。'
  const heading = row ? row.name + ' · 角色面板' : '已同步角色'
  return {
    text: [heading, note, ...entries.map(entry => entry.title + '：' + entry.command), hint].join('\n'),
    card: createCard('panel', heading, {
      title: createHash('sha256').update(JSON.stringify([uid, row?.id, profile.observedAt, entries])).digest('hex').slice(0, 16),
      entries, note, hint
    })
  }
}

export async function handleQuery (event) {
  const reply = await accountReply(event) ?? replyToCommand(event.msg)
  if (!reply) return false

  let image
  if (reply.card && event.runtime?.render) {
    try {
      const saveId = `${reply.card.kind}-${reply.card.title}`
      image = await event.runtime.render(pluginName, 'card', { ...reply.card, saveId }, { retType: 'base64' })
    } catch (error) {
      console.warn('[azur-promilia-plugin] 图片渲染失败', error)
    }
  }

  if (image) await event.reply(reply.link ? [image, '\n' + reply.link] : image)
  else if (reply.text) await event.reply(reply.text)
  return true
}

export function replyToCommand (message) {
  if (new RegExp(help).test(message)) {
    return {
      text: ['蓝色星原：旅谣', ...helpEntries.map(entry => entry.command)].join('\n'),
      card: createCard('help', '指令手册', { entries: helpEntries })
    }
  }

  if (new RegExp(roster).test(message)) {
    return {
      text: ['已收录角色', characters.map(character => character.name).join('、'), '完整角色图鉴', listPage].join('\n'),
      card: createCard('roster', '角色名录', { entries: characters }),
      link: listPage
    }
  }

  const match = new RegExp(query).exec(message)
  if (!match) return undefined

  const [, requestedName, action] = match
  const name = requestedName.trim()
  const character = lookup.get(name)
  if (!character) {
    return { text: [`暂未收录「${name}」。`, '可以发送 #星原角色列表，或查看完整角色图鉴。', listPage].join('\n') }
  }

  if (action === '攻略') {
    const options = builds[character.name]
    if (options) {
      return {
        card: createCard('guide', character.name, {
          character,
          build: character.guideCard || buildGuide(character, options),
          options,
          equipmentGroups: Object.entries(equipmentCategories).map(([key, label]) => ({
            key,
            label,
            items: options[key].map(item => ({ ...item, image: icons[item.name] }))
          })),
          alternateTeams: options.teams.slice(1).map(team => ({
            ...team,
            portraits: teamMembers(team, character)
          }))
        })
      }
    }

    if (!character.guide) {
      return { text: [`${character.name} 暂未收录专属攻略。`, 'BWIKI 攻略目录', guidePage].join('\n') }
    }

    const link = wiki + encodeURIComponent(character.guide)
    return {
      text: [`${character.name}｜BWIKI 攻略`, link, guideNote].join('\n'),
      card: createCard('guide', character.name, { character, note: guideNote }),
      link
    }
  }

  const link = character.profileUrl || wiki + encodeURIComponent(character.name)
  return {
    text: [
      `${character.name}｜${character.rarity} 星`,
      `元素：${character.elements.join('、')}`,
      `职业：${character.role}`,
      '完整资料见 BWIKI',
      link
    ].join('\n'),
    card: createCard('character', character.name, { character }),
    link
  }
}
