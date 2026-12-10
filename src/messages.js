export const shortcutNote = '! / ！ 可代替 #星原，例如发送【!更新面板】或【！小玉面板】。'
export const helpGroups = [
  { title: '账号与 UID', entries: [
    { title: '绑定并选用 UID', command: '#星原绑定uid 123456789' },
    { title: '查看已绑定 UID', command: '#星原uid' },
    { title: '切换 UID（可加指定 UID）', command: '#星原切换uid' },
    { title: '删除当前或指定 UID', command: '#星原删除uid' }
  ] },
  { title: '角色面板', entries: [
    { title: '私聊发 data.json（免域名）', command: '!导入数据' },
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

const bind = '请先发送【#星原绑定uid 你的UID】来绑定查询目标，也可使用【!绑定uid 你的UID】。'
const update = '【#星原更新面板】（【!更新面板】）'
const detail = '发送【#星原角色名面板】查看详情，也可使用【!小玉面板】。'
const sync = '请确认星图导出包含角色数据，再用 sync.js 同步。'
export const messages = {
  bind: '还没有绑定星原 UID。发送【#星原导入数据】（【!导入数据】）上传后自动绑定。\n' + bind,
  importNotConfigured: '星原导入尚未配置，请管理员为面板服务和 Yunzai 设置相同的 AZUR_PANEL_TICKET_TOKEN。',
  importFailed: '暂时无法生成星原导入链接，请稍后重试或联系管理员检查票据配置。',
  importPrivate: '无需外网域名，请私聊机器人直接发送 data.json 文件。请勿发到群里，以免其他群友下载你的抽卡和背包记录。导入成功后回群发送【!面板】或【!小玉面板】。',
  importFileGuide: '请直接在私聊把 data.json 文件发给我，手机 QQ 和电脑 QQ 都可以，支持星图 v1 和悠悠 v2。可先在电脑或云电脑导出，再把文件转到手机 QQ。导入后发送【!面板】或【!小玉面板】。',
  importJsonOnly: '请发送星图或悠悠导出的 data.json 文件。',
  importFileSize: '导出文件超过 20 MiB，暂时无法导入。',
  importBusy: '正在处理文件导入，请稍后重试。',
  importDownloadFailed: '暂时无法读取这个 QQ 文件，请重新发送 data.json。若仍失败，请联系管理员检查文件适配器。',
  importInvalidJson: 'JSON 文件不完整或格式损坏，请重新导出并发送 data.json。',
  importInvalidExport: reason => '导入失败。' + reason,
  importConflict: '这个 UID 已有其他来源的快照，或绑定数量已满，请联系管理员。',
  importUploadFailed: '无法保存星原面板快照，请稍后重新发文件或联系管理员。',
  importSuccess: (profile, pending) => '已导入 UID ' + profile.uid + '：' + profile.characters.map(row => row.name).join('、') + '。' +
    (pending ? '快照已保存，QQ 绑定暂未写入机器人，请稍后发送【!更新面板】。' : '已自动绑定 QQ。发送【!面板】或【!小玉面板】查看。'),
  importSent: '专属导入链接已通过私聊发给你，请在 30 分钟内打开。也可以直接私聊发送 data.json。',
  importIntro: '这是你的 QQ 专属导入链接，30 分钟有效，请勿转发。',
  importSteps: '选择 data.json 或粘贴导出 JSON，确认后自动绑定。手机可导入电脑导出的文件。回 QQ 发送【!面板】；已有绑定时用【!更新面板】切到刚导入的 UID。',
  invalidUid: 'UID 格式不正确，请发送【#星原绑定uid 你的UID】。UID 应为 1～24 位数字，且不能全为 0。',
  bound: uid => '绑定星原 UID 成功：' + uid,
  alreadyBound: uid => '这个星原 UID 已绑定：' + uid,
  switched: uid => '已切换至星原 UID：' + uid,
  onlyUid: uid => '当前只绑定了一个星原 UID：' + uid,
  notBound: '这个 UID 尚未绑定到你的 QQ，请发送【#星原uid】查看绑定列表。',
  removed: uid => '已解除绑定：' + uid,
  uidHeading: '星原 UID 绑定列表',
  uidHint: '发送【#星原切换uid UID】切换，【#星原删除uid UID】删除。也可使用 ! / ！ 短写。',
  accountUnavailable: '暂时无法读取星原 UID 绑定，请稍后重试。',
  mentionOne: '查群友面板时请只 @ 一位群友。',
  mentionUnbound: '这位群友还没有绑定星原 UID。请对方先绑定，或在面板指令末尾填写游戏 UID。',
  serviceUnconfigured: '这台机器人还没有配置星原面板服务，请联系管理员。',
  serviceAddress: '星原面板服务地址配置有误，请联系管理员。',
  serviceUnavailable: '获取星原面板失败，暂时连不上同步服务，请稍后重试。',
  serviceAuth: '获取星原面板失败，服务鉴权失败，请联系管理员检查读取令牌。',
  serviceError: '获取星原面板失败，同步服务暂时不可用，请稍后重试。',
  noPanel: '暂无已同步的角色面板。' + sync + ' 上传后发送' + update + '。同步命令：node panel-service/sync.js "路径/data.json"',
  wrongSnapshot: '面板快照的 UID 与查询目标不一致，请联系管理员。',
  badSnapshot: '星原面板快照格式异常，请重新同步或联系管理员。',
  unknownRole: name => '未能识别角色【' + name + '】。请发送【#星原角色列表】查看支持的全名和别名。',
  noRole: name => '暂无【' + name + '】的面板数据。' + sync + ' 上传后发送' + update + '。',
  cooldown: seconds => '请求过快，请 ' + seconds + ' 秒后再试' + update + '。',
  refreshing: '正在读取星原面板快照，请稍等片刻。',
  refreshed: names => '获取角色面板数据成功，本次快照包含：' + names.join('、'),
  unchanged: '面板快照未变化。同步新的星图导出后，可再次发送' + update + '。',
  panelHeading: '已同步角色',
  detail,
  detailHint: '仅展示快照已有字段，缺失属性未观测。发送【#星原面板】查看列表。',
  source: '数据来源：星原面板同步服务',
  updateOwner: '只有机器人主人可以更新星原插件。',
  updateBusy: '星原正在更新，请稍等片刻。',
  updateManual: '当前是手动安装的版本，请重新下载星原插件。',
  updateBranch: '请切换到插件的 main 分支后再发送【#星原更新】。',
  updateDirty: '插件有本地修改，请先提交或备份，再发送【#星原更新】。',
  updateRestart: '插件入口或共享模块有变更，请重启 Yunzai 后生效。',
  updateLatest: '星原插件已经是最新版啦。',
  updateReloadFailed: '新版文件已下载，指令重载失败。当前仍使用上一版指令，请查看服务器日志。',
  updateSuccess: '星原更新成功',
  updateFailed: '星原插件更新失败，请检查网络和插件仓库后再发送【#星原更新】。'
}
