import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const pluginDirectory = fileURLToPath(new URL('../', import.meta.url))
let updating = false

export async function updatePlugin () {
  if (updating) return '星原插件正在更新，请稍后再试。'
  if (!existsSync(new URL('../.git', import.meta.url))) {
    return '当前是手动安装的版本，请重新下载插件更新。'
  }

  updating = true
  try {
    const git = async (...args) => {
      const { stdout } = await run('git', args, {
        cwd: pluginDirectory,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' },
        timeout: 45_000,
        windowsHide: true
      })
      return stdout.trim()
    }

    const branch = await git('branch', '--show-current')
    if (branch !== 'main') return '请切换到插件的 main 分支后再更新。'
    if (await git('status', '--porcelain', '--untracked-files=no')) {
      return '插件有本地修改，请先提交或备份修改后再更新。'
    }

    const before = await git('rev-parse', 'HEAD')
    await git('pull', '--ff-only', '--no-rebase', 'origin', 'main')
    const after = await git('rev-parse', 'HEAD')
    if (before === after) return '星原插件已是最新版本。'
    return `星原插件已更新到 ${after.slice(0, 7)}，重启 Miao-Yunzai 后生效。`
  } catch {
    return '星原插件更新失败。请检查服务器上的 Git、网络连接及插件的 origin 分支。'
  } finally {
    updating = false
  }
}
