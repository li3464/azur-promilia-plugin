import { fromExport, maxExportBytes } from './import-protocol.js'
import { windowsScript } from './import-windows.js'

const address = new URL(location.href)
const fragment = new URLSearchParams(address.hash.slice(1))
const ticket = fragment.get('ticket') || address.searchParams.get('ticket')
history.replaceState(null, '', '/import')
const $ = id => document.getElementById(id)
const authorized = /^[\w-]{1,160}\.[\w-]{43}$/.test(ticket || '')
let profile
let previewVersion = 0
let uploading = false
const status = text => { $('status').textContent = text }
if (!authorized) status('导入链接无效，请回 QQ 重新发送【#星原导入数据】。')
$('download').disabled = !authorized

function preview (raw) {
  if (new Blob([raw]).size > maxExportBytes) throw new Error('导出文件超过 20 MiB。')
  let input
  try {
    input = JSON.parse(raw.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('JSON 无法解析，请检查是否复制或选择了完整的 data.json。')
  }
  profile = fromExport(input)
  const names = profile.characters.slice(0, 5).map(row => row.name)
  $('preview').textContent = 'UID ' + profile.uid + ' · ' + profile.characters.length + ' 名角色 · ' + names.join('、')
  $('submit').disabled = !authorized || uploading
}

async function selectFile (file) {
  if (!file) return
  const version = ++previewVersion
  clearPreview()
  try {
    if (file.size > maxExportBytes) throw new Error('导出文件超过 20 MiB。')
    const raw = typeof file.text === 'function' ? await file.text() : await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => reject(new Error('读取文件失败，请重试或粘贴 JSON。'))
      reader.readAsText(file)
    })
    if (version === previewVersion) preview(raw)
  } catch (error) {
    if (version === previewVersion) status(error.message)
  }
}

function clearPreview () {
  profile = undefined
  $('submit').disabled = true
  $('preview').textContent = ''
  status('')
}

$('file').addEventListener('change', event => selectFile(event.target.files[0]))
const drop = $('drop')
drop.addEventListener('dragover', event => {
  event.preventDefault()
  drop.classList.add('active')
})
drop.addEventListener('dragleave', () => drop.classList.remove('active'))
drop.addEventListener('drop', event => {
  event.preventDefault()
  drop.classList.remove('active')
  selectFile(event.dataTransfer.files[0])
})
$('preview-paste').addEventListener('click', () => {
  previewVersion++
  clearPreview()
  try {
    preview($('json').value)
  } catch (error) {
    status(error.message)
  }
})
$('json').addEventListener('input', () => {
  previewVersion++
  clearPreview()
})

async function post (path, value) {
  const response = await fetch(path, {
    method: 'POST', redirect: 'error', credentials: 'omit',
    headers: { 'content-type': 'application/json', 'x-azur-ticket': ticket },
    body: JSON.stringify(value)
  })
  if (response.status === 401) throw new Error('专属链接已失效，请回 QQ 重新发送【#星原导入数据】。')
  if (response.status === 409) throw new Error('该 UID 已有其他来源的快照，或绑定数量已满。请联系管理员。')
  if (response.status === 429) throw new Error('导入服务正忙，请稍后重试。')
  if (!response.ok) throw new Error('导入服务未接受请求，请检查导出文件或稍后重试。')
  return response.json()
}

$('submit').addEventListener('click', async () => {
  if (!authorized || !profile || uploading) return
  uploading = true
  $('submit').disabled = true
  status('正在导入面板…')
  try {
    const result = await post('/v1/import', profile)
    status('已导入 UID ' + result.uid + ' 的 ' + result.saved + ' 名角色并绑定 QQ。回 QQ 发送【!面板】或【!更新面板】。')
  } catch (error) {
    status(error instanceof TypeError ? '暂时无法连接导入服务，请稍后重试。' : error.message)
  } finally {
    uploading = false
    $('submit').disabled = !profile
  }
})

$('download').addEventListener('click', async () => {
  $('download').disabled = true
  try {
    const { syncToken } = await post('/v1/import-session', {})
    const script = windowsScript(location.origin, syncToken)
    const url = URL.createObjectURL(new Blob([script], { type: 'application/octet-stream' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'azur-sync.cmd'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
    $('script-status').textContent = '已生成脚本，请勿分享。'
  } catch (error) {
    $('script-status').textContent = error.message
  } finally {
    $('download').disabled = false
  }
})

$('copy').addEventListener('click', async () => {
  const command = $('command')
  try {
    await navigator.clipboard.writeText(command.value)
    $('script-status').textContent = '已复制命令。'
  } catch {
    command.focus()
    command.select()
    $('script-status').textContent = '请长按或手动复制已选中的命令。'
  }
})
