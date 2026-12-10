import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const pluginDirectory = fileURLToPath(new URL('../', import.meta.url))
let updating = false
let pendingReload = false
let restartRequired = false

export async function updatePlugin (reloadCommands, { force = false } = {}) {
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
    if (before !== after) {
      pendingReload = true
      const changed = await git('diff', '--name-only', before, after, '--', 'index.js', 'src/runtime.js', 'src/update.js', 'src/command-patterns.js', 'panel-service/protocol.js')
      restartRequired ||= Boolean(changed)
    }
    if (!pendingReload && !force) {
      return restartRequired
        ? '星原插件已是最新版本。插件入口或共享协议变更仍需重启 Miao-Yunzai 后生效。'
        : '星原插件已是最新版本。'
    }

    try {
      await reloadCommands()
    } catch (error) {
      console.error('[azur-promilia-plugin] 热重载失败', error)
      return '新版文件已下载，但热重载失败。当前继续使用上一版指令，请查看服务器日志。'
    }

    pendingReload = false
    return restartRequired
      ? '星原更新成功。插件入口或共享协议变更需重启 Miao-Yunzai 后生效。'
      : '星原更新成功'
  } catch {
    return '星原插件更新失败。请检查服务器上的 Git、网络连接及插件的 origin 分支。'
  } finally {
    updating = false
  }
}
