import plugin from '../../lib/plugins/plugin.js'
import { handleQuery, reloadCommands } from './src/runtime.js'
import { updatePlugin } from './src/update.js'

export class AzurPromilia extends plugin {
  constructor () {
    super({
      name: '蓝色星原',
      dsc: '蓝色星原：旅谣的角色图鉴与攻略',
      event: 'message',
      priority: 100,
      rule: [
        { reg: '^#?星原\\s*(?:强制\\s*)?更新$', fnc: 'update' },
        { reg: '^#?星原.*$', fnc: 'query' }
      ]
    })
  }

  async query (e) {
    return handleQuery(e)
  }

  async update (e) {
    if (!e.isGroup) return false
    if (!e.isMaster) {
      await e.reply('只有机器人主人可以更新星原插件。')
      return true
    }

    await e.reply(await updatePlugin(reloadCommands, { force: e.msg.includes('强制') }))
    return true
  }
}
