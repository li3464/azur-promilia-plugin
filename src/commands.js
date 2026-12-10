import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { panelUrl, validUid, validateProfile } from '../panel-service/protocol.js?panel=2'
import {
  accountCommand, help, panelTarget, query, roster, showUid, splitCommand
} from './command-patterns.js'

const pluginName = basename(fileURLToPath(new URL('../', import.meta.url)))
const characters = JSON.parse(readFileSync(new URL('../data/characters.json', import.meta.url), 'utf8'))
const { builds, icons = {} } = JSON.parse(readFileSync(new URL('../data/wiki.json', import.meta.url), 'utf8'))
const charactersByName = new Map(characters.map(character => [character.name, character]))
const equipmentCategories = { weapons: '武器', spirits: '灵子', equipment: '装备' }
const wiki = 'https://wiki.biligame.com/ap/'
const listPage = wiki + encodeURIComponent('角色图鉴')
const guidePage = wiki + encodeURIComponent('攻略')

export { infoRules as commands } from './command-patterns.js'

const lookup = new Map(characters.flatMap(character =>
  [character.name, ...character.aliases].map(name => [name, character])
))

const shortcutNote = '! / ！ 可代替 #星原，例如 !更新面板、！小玉面板。'
const helpGroups = [
  { title: '账号与 UID', entries: [
    { title: '绑定并选用 UID', command: '#星原绑定uid 123456789' },
    { title: '查看已绑定 UID', command: '#星原uid' },
    { title: '切换 UID（可加指定 UID）', command: '#星原切换uid' },
    { title: '删除当前或指定 UID', command: '#星原删除uid' }
  ] },
  { title: '角色面板', entries: [
    { title: '已同步角色列表', command: '#星原面板' },
    { title: '读取最新同步快照', command: '#星原更新面板' },
    { title: '查询自己的角色', command: '#星原小玉面板' },
    { title: '查指定 UID', command: '#星原小玉面板 123456789' },
    { title: '查群友（使用 QQ 的 @）', command: '#星原小玉面板@某人' }
  ] },
  { title: '图鉴与攻略', entries: [
    { title: '角色列表', command: '#星原角色列表' },
    { title: '角色图鉴', command: '#星原涂山小玉图鉴' },
    { title: '角色攻略', command: '#星原小玉攻略' }
  ] },
  { title: '插件管理 · 群聊主人', entries: [
    { title: '拉取插件更新', command: '#星原更新' },
    { title: '拉取并重新加载指令', command: '#星原强制更新' }
  ] }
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

// Match account actions separately so refresh and list aliases never become role names.
const listActions = /^(?:面板角色|角色面板|面板)(?:列表)?$/
const refreshActions = /^(?:更新面板|面板更新)$/
const accountKey = qq => 'azur-promilia:account:' + qq

async function changeAccount (redis, key, action, target) {
  const saved = await redis.hGetAll(key)
  const known = [...new Set([...(saved.uids || '').split(','), saved.uid].filter(validUid))]
  let active = validUid(saved.uid) ? saved.uid : known[0]
  if (!action) {
    return known.length
      ? '当前星原 UID：' + active + '\n已绑定：' + known.join('、')
      : '请先发送 #星原绑定uid 你的游戏UID。'
  }
  const save = () => redis.hSet(key, { uid: active, uids: known.join(',') })
  if (action === '绑定') {
    if (!known.includes(target)) known.push(target)
    active = target
    await save()
    return '已绑定星原 UID ' + active + '。'
  }
  if (!known.length) return '还没有绑定星原 UID。'
  if (target && !known.includes(target)) return '这个 UID 尚未绑定到你的 QQ。'
  if (action === '切换') {
    if (!target && known.length === 1) return '当前只绑定了一个星原 UID：' + active
    active = target || known[(known.indexOf(active) + 1) % known.length]
    await save()
    return '已切换至星原 UID ' + active + '。'
  }
  const removed = target || active
  known.splice(known.indexOf(removed), 1)
  if (!known.length) {
    await redis.del(key)
    return '已解除绑定。'
  }
  if (active === removed) active = known[0]
  await save()
  return '已解除绑定 ' + removed + '。当前星原 UID：' + active
}

async function accountReply (event, { body: message, shortcut }) {
  const account = accountCommand.exec(message)
  const showAccount = showUid.test(message)
  const panel = panelTarget.exec(message)
  if (!(account || showAccount || panel)) return
  const owner = String(event.user_id ?? '')
  const redis = globalThis.redis
  if (account || showAccount) {
    const [, action, raw = ''] = account || []
    const target = raw.trim()
    if (shortcut && target && !/^\d+$/.test(target)) return
    if ((action === '绑定' || target) && !validUid(target)) {
      return { text: '请在星原 UID 指令后填写游戏里的数字 UID。' }
    }
    if (!validUid(owner) || !redis) return { text: '星原账号存储暂不可用。' }
    try {
      return { text: await changeAccount(redis, accountKey(owner), action, target) }
    } catch {
      return { text: '星原账号存储暂不可用，请稍后再试。' }
    }
  }

  const [, action, explicitUid] = panel
  const refresh = refreshActions.test(action)
  const queryName = refresh || listActions.test(action) ? '' : action.replace(/(?:面板|面版|详情|详细)$/, '').trim()
  if (shortcut && queryName && !lookup.has(queryName)) return
  const { AZUR_PANEL_URL, AZUR_PANEL_READ_TOKEN } = process.env
  if (!AZUR_PANEL_URL || !AZUR_PANEL_READ_TOKEN) {
    return { text: '这台机器人还没有配置星原面板服务，请联系管理员。' }
  }
  let uid = explicitUid
  if (!uid) {
    const mentions = Array.isArray(event.message) ? event.message.filter(segment =>
      segment.type === 'at' && String(segment.qq) !== String(event.self_id)) : []
    const mentioned = mentions[0]?.qq ?? (!event.atBot ? event.at : undefined)
    if (mentions.length > 1 || (mentioned != null && !validUid(String(mentioned)))) {
      return { text: '查群友面板时请只 @ 一位群友。' }
    }
    const qq = mentioned == null ? owner : String(mentioned)
    if (!validUid(qq) || !redis) return { text: '星原账号存储暂不可用。' }
    try {
      uid = await redis.hGet(accountKey(qq), 'uid')
    } catch {
      return { text: '星原账号存储暂不可用，请稍后再试。' }
    }
    if (!uid) return { text: mentioned == null ? '请先发送 #星原绑定uid 你的游戏UID。' : '这位群友还没有绑定星原 UID。' }
  }
  if (!validUid(uid)) return { text: 'UID 无效，请核对游戏 UID 或重新绑定。' }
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
  if (response.status === 404) return { text: '这个 UID 暂无已同步的角色面板。请先导出星图 data.json，配置同步令牌后运行 node panel-service/sync.js "路径/data.json"。' }
  if (!response.ok) return { text: '星原面板服务暂时不可用，请稍后再试。' }

  let profile
  try {
    const data = await response.json()
    if (validUid(data?.uid) && data.uid !== uid) return { text: '面板快照的 UID 与绑定不一致，请联系管理员。' }
    profile = validateProfile(data, uid)
  } catch {
    return { text: '星原面板快照格式异常，请重新同步或联系管理员。' }
  }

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
  if (refresh) {
    const names = profile.characters.map(character => character.name).join('、')
    return { text: '已读取最新快照，共 ' + profile.characters.length + ' 名角色。\n' + names + '\n' + note }
  }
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
  const command = splitCommand(event.msg)
  if (!command) return false
  const reply = await accountReply(event, command) ?? guideReply(command)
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
  const command = splitCommand(message)
  return command && guideReply(command)
}

function guideReply ({ body, shortcut }) {
  if (help.test(body)) {
    return {
      text: ['蓝色星原：旅谣', shortcutNote, ...helpGroups.flatMap(group => [group.title, ...group.entries.map(entry => entry.command)])].join('\n'),
      card: createCard('help', '指令手册', { groups: helpGroups, shortcutNote })
    }
  }

  if (roster.test(body)) {
    return {
      text: ['已收录角色', characters.map(character => character.name).join('、'), '完整角色图鉴', listPage].join('\n'),
      card: createCard('roster', '角色名录', { entries: characters }),
      link: listPage
    }
  }

  const match = query.exec(body)
  if (!match) return undefined

  const [, requestedName, action] = match
  const name = requestedName.trim()
  const character = lookup.get(name)
  if (!character) {
    if (shortcut) return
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
