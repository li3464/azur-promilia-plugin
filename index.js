import plugin from '../../lib/plugins/plugin.js'
import { commands, replyToCommand } from './src/commands.js'

export class AzurPromilia extends plugin {
  constructor () {
    super({
      name: '蓝色星原',
      dsc: '蓝色星原：旅谣的角色图鉴与攻略',
      event: 'message',
      priority: 100,
      rule: commands.map(reg => ({ reg, fnc: 'query' }))
    })
  }

  async query (e) {
    await e.reply(replyToCommand(e.msg))
    return true
  }
}
