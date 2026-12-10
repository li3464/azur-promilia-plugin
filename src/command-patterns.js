const legacyPrefix = /#?星原/
const prefix = new RegExp('(' + legacyPrefix.source + '|[!！](?=\\s*\\S))')
const envelope = new RegExp('^' + prefix.source + '\\s*(.*)$')

export const help = /^(?:帮助|面板帮助|菜单|指令|[hH][eE][lL][pP])?$/
export const roster = /^(?:角色列表|角色图鉴)$/
export const query = /^(.{1,50}?)\s*(图鉴|攻略)$/
export const accountCommand = /^(绑定|切换|删除|解绑)\s*(?:[uU][iI][dD]\s*)?\+?\s*(.*)$/
export const importData = /^(?:导入数据|导入帮助|导入数据帮助|面板导入|面板教程)$/
export const showUid = /^(?:查看\s*)?[uU][iI][dD]$/
export const panelTarget = /^(更新面板|面板更新|(?:面板角色|角色面板|面板)(?:列表)?|.{1,50}?\s*(?:面板|面版|详情|详细))(?:\s*(\d+))?$/
const update = /^(?:强制\s*)?更新$/

function withPrefix (...patterns) {
  return '^' + prefix.source + '\\s*(?:' + patterns.map(pattern => pattern.source.slice(1, -1)).join('|') + ')\s*$'
}

export const updateRule = withPrefix(update)
export const infoRules = [help, roster, query].map(pattern => withPrefix(pattern))
export const queryRule = '^(?:' + legacyPrefix.source + '.*|' +
  withPrefix(help, roster, query, accountCommand, importData, showUid, panelTarget).slice(1, -1) + ')$'

export function splitCommand (message) {
  const match = envelope.exec((message || '').normalize('NFKC').trim())
  if (match) return { body: match[2], shortcut: match[1] === '!' }
}
