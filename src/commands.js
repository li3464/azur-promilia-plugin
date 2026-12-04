import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'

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
  { title: '个人角色面板', command: '#星原小玉面板' },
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

const panelUsage = '用法：#星原录入面板 小玉 | 等级=80 | 攻击力=2300 | 暴击率=45%'

async function accountReply (event) {
  const message = event.msg.normalize('NFKC').trim()
  const bind = /^#?星原\s*绑定\s*(?:uid\s*)?(.*)$/i.exec(message)
  const unbind = /^#?星原\s*解绑(?:\s*uid)?$/i.test(message)
  const input = /^#?星原\s*录入面板(?:\s+(.*))?$/.exec(message)
  const panel = /^#?星原\s*(.{0,50}?)\s*面板$/.exec(message)
  if (!(bind || unbind || input || panel)) return
  const owner = String(event.user_id ?? '')
  const redis = globalThis.redis
  if (!/^[0-9]{1,24}$/.test(owner) || !redis) return { text: '星原账号存储暂不可用。' }
  const key = 'azur-promilia:account:' + owner
  try {
    if (bind) {
      const uid = bind[1].trim()
      if (!/^[0-9]{4,20}$/.test(uid)) return { text: '请发送 #星原绑定UID 后加游戏里的数字 UID。' }
      await redis.hSet(key, 'uid', uid)
      return { text: '已绑定星原 UID ' + uid + '。' }
    }
    if (unbind) {
      await redis.del(key)
      return { text: '已解除绑定，并清除你录入的面板。' }
    }

    const uid = await redis.hGet(key, 'uid')
    if (!uid) return { text: '请先发送 #星原绑定UID 你的游戏UID。' }
    const [name, ...fields] = input ? (input[1] ?? '').split('|') : [panel[1]]
    const character = lookup.get(name.trim())
    if (!character) {
      return { text: input ? panelUsage : '已绑定 UID ' + uid + '。发送 #星原角色名面板 查看已录入的角色面板。' }
    }
    const field = uid + ':' + character.name
    if (input) {
      const entries = fields.map(value => /^\s*([\p{L}0-9 ]{1,12})\s*=\s*([\p{L}\p{N} .%+·/-]{1,40})\s*$/u.exec(value))
      if (!entries.length || entries.length > 12 || entries.some(entry => !entry)) return { text: panelUsage }
      const values = Object.fromEntries(entries.map(([, label, value]) => [label.trim(), value.trim()]))
      await redis.hSet(key, field, JSON.stringify(values))
      return { text: character.name + '的面板已保存。' }
    }

    const snapshot = await redis.hGet(key, field)
    if (!snapshot) return { text: '这个 UID 还没有录入' + character.name + '的面板。\n' + panelUsage }
    const entries = Object.entries(JSON.parse(snapshot)).map(([title, command]) => ({ title, command }))
    const heading = character.name + ' · 个人面板'
    const note = 'UID ' + uid + ' · 玩家手动录入'
    return {
      text: [heading, note, ...entries.map(entry => entry.title + '：' + entry.command)].join('\n'),
      card: createCard('panel', heading, {
        title: createHash('sha256').update(owner + ':' + field).digest('hex').slice(0, 16),
        entries, note
      })
    }
  } catch (error) {
    console.warn('[azur-promilia-plugin] 面板存储异常', error.code || error.name)
    return { text: '面板存储暂不可用，请稍后再试。' }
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
