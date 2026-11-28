import { readFileSync } from 'node:fs'

const characters = JSON.parse(readFileSync(new URL('../data/characters.json', import.meta.url), 'utf8'))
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

export function replyToCommand (message) {
  if (new RegExp(help).test(message)) {
    return [
      '蓝色星原：旅谣',
      '#星原角色列表',
      '#星原涂山小玉图鉴',
      '#星原涂山小玉攻略',
      '#星原更新（机器人主人）'
    ].join('\n')
  }

  if (new RegExp(roster).test(message)) {
    return ['已收录角色', characters.map(character => character.name).join('、'), '完整角色图鉴', listPage].join('\n')
  }

  const match = new RegExp(query).exec(message)
  if (!match) return undefined

  const [, requestedName, action] = match
  const name = requestedName.trim()
  const character = lookup.get(name)
  if (!character) {
    return [`暂未收录「${name}」。`, '可以发送 #星原角色列表，或查看完整角色图鉴。', listPage].join('\n')
  }

  if (action === '攻略') {
    if (!character.guide) {
      return [`${character.name} 暂未收录专属攻略。`, 'BWIKI 攻略目录', guidePage].join('\n')
    }

    return [`${character.name}｜BWIKI 攻略`, wiki + encodeURIComponent(character.guide), '攻略可能基于旧版本，请以游戏内数据为准。'].join('\n')
  }

  return [
    `${character.name}｜${character.rarity} 星`,
    `元素：${character.elements.join('、')}`,
    `职业：${character.role}`,
    '完整资料见 BWIKI',
    wiki + encodeURIComponent(character.name)
  ].join('\n')
}
