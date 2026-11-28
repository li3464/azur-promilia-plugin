import plugin from '../../lib/plugins/plugin.js'
import { commands, replyToCommand } from './src/commands.js'
import { updatePlugin } from './src/update.js'

export class AzurPromilia extends plugin {
  constructor () {
    super({
      name: '蓝色星原',
      dsc: '蓝色星原：旅谣的角色图鉴与攻略',
      event: 'message',
      priority: 100,
      rule: [
        { reg: '^#?星原\\s*更新$', fnc: 'update' },
        ...commands.map(reg => ({ reg, fnc: 'query' }))
      ]
    })
  }

  async query (e) {
    await e.reply(replyToCommand(e.msg))
    return true
  }

  async update (e) {
    if (!e.isGroup) return false
    if (!e.isMaster) {
      await e.reply('只有机器人主人可以更新星原插件。')
      return true
    }

    await e.reply(await updatePlugin())
    return true
  }
}
