import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import plugin from '../../lib/plugins/plugin.js'
import { reloadCommands, replyToCommand } from './src/runtime.js'
import { updatePlugin } from './src/update.js'

const pluginName = basename(fileURLToPath(new URL('.', import.meta.url)))

export class AzurPromilia extends plugin {
  constructor () {
    super({
      name: '蓝色星原',
      dsc: '蓝色星原：旅谣的角色图鉴与攻略',
      event: 'message',
      priority: 100,
      rule: [
        { reg: '^#?星原\\s*更新$', fnc: 'update' },
        { reg: '^#?星原.*$', fnc: 'query' }
      ]
    })
  }

  async query (e) {
    const reply = replyToCommand(e.msg)
    if (reply === undefined) return false

    let image
    if (reply.card && e.runtime?.render) {
      try {
        const saveId = encodeURIComponent(`${reply.card.kind}-${reply.card.title}`)
        image = await e.runtime.render(pluginName, 'card', { ...reply.card, saveId }, { retType: 'base64' })
      } catch (error) {
        console.warn('[azur-promilia-plugin] 图片渲染失败', error)
      }
    }

    await e.reply(image ? (reply.link ? [image, '\n' + reply.link] : image) : reply.text)
    return true
  }

  async update (e) {
    if (!e.isGroup) return false
    if (!e.isMaster) {
      await e.reply('只有机器人主人可以更新星原插件。')
      return true
    }

    await e.reply(await updatePlugin(reloadCommands))
    return true
  }
}
