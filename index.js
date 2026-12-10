import { messages as m } from './src/messages.js'
import plugin from '../../lib/plugins/plugin.js'
import { handlePrivateFile, handleQuery, reloadCommands } from './src/runtime.js'
import { updatePlugin } from './src/update.js'
import { queryRule, updateRule } from './src/command-patterns.js'

export class AzurPromilia extends plugin {
  constructor () {
    super({
      name: '蓝色星原',
      dsc: '蓝色星原：旅谣的角色图鉴与攻略',
      event: 'message',
      priority: 100,
      rule: [
        { reg: updateRule, fnc: 'update' },
        { reg: queryRule, fnc: 'query' }
      ]
    })
  }

  async accept (e) {
    return handlePrivateFile(e)
  }

  async query (e) {
    return handleQuery(e)
  }

  async update (e) {
    if (!e.isGroup) return false
    if (!e.isMaster) {
      await e.reply(m.updateOwner)
      return true
    }

    await e.reply(await updatePlugin(reloadCommands, { force: e.msg.includes('强制') }))
    return true
  }
}
