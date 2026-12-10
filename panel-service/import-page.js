export const importPage = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>星原面板导入</title><link rel="stylesheet" href="/import.css"><script type="module" src="/import-client.js"></script></head>
<body><main>
<h1>导入星原面板</h1>
<p>导入后自动绑定本次申请链接的 QQ。此链接和下载的脚本只供本人使用。</p>
<section><h2>选择导出文件</h2>
<label id="drop" for="file">选择或拖入 data.json</label><input id="file" type="file" accept=".json,application/json">
<details><summary>粘贴 JSON</summary>
<p>如果手机 QQ 无法选择文件，可粘贴内容，或点右上角【在浏览器中打开】。</p>
<label for="json">导出 JSON</label><textarea id="json" rows="5" spellcheck="false"></textarea>
<button id="preview-paste" type="button">预览粘贴的数据</button></details>
<p id="preview" aria-live="polite"></p>
<button id="submit" type="button" disabled>确认导入并绑定</button>
<p id="status" role="status" aria-live="polite"></p></section>
<details><summary>Windows 自动同步</summary>
<p>下载纯文本 azur-sync.cmd，把 data.json 拖到脚本上即可。无需 Node.js 或管理员权限。脚本包含个人长期令牌，请勿分享。反复运行可上传新导出。</p>
<button id="download" type="button" disabled>下载 azur-sync.cmd</button>
<label for="command">也可在脚本目录运行</label><input id="command" readonly value='azur-sync.cmd "C:\\路径\\data.json"'>
<button id="copy" type="button">复制命令</button><p id="script-status" role="status"></p></details>
<section><h2>手机怎么用</h2><p>游戏通信在客户端内加密，手机无法靠本地抓包代理读取明文面板。可在电脑或云电脑用星图或兼容工具导出 data.json，再传到手机导入。</p>
<p>仅上传面板所需数据。导入后，知道 UID 的机器人用户可以查询此快照。第三方实时采集工具存在账号风险，请先阅读<a href="https://www.taptap.cn/moment/874001843280152587">官方公平运营声明</a>。</p></section>
<noscript>请启用 JavaScript 后打开此页。</noscript>
</main></body></html>`

const assets = {
  '/import.css': ['import.css', 'text/css; charset=utf-8'],
  '/import-client.js': ['import-client.js', 'text/javascript; charset=utf-8'],
  '/import-protocol.js': ['protocol.js', 'text/javascript; charset=utf-8'],
  '/import-windows.js': ['import-windows.js', 'text/javascript; charset=utf-8']
}

export function importAsset (path) {
  if (!Object.hasOwn(assets, path)) return
  const [file, type] = assets[path]
  return { file: new URL(file, import.meta.url), type }
}
