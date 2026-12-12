import { messages as m } from './messages.js'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const pluginDirectory = fileURLToPath(new URL('../', import.meta.url))
let updating = false
let pendingReload = false
let restartRequired = false

function gitErrorSummary (error) {
  return String(error?.stderr || error?.message || 'Git error')
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .split(/\r?\n/)
    .map(line => (/authorization|proxy-authorization|password|passwd|token|secret|cookie/i.test(line)
      ? '[敏感行已隐藏]'
      : line.replace(/\b(?:https?|ssh|git):\/\/[^\s'"]+/gi, value => {
        try { return new URL(value).hostname || '[地址已隐藏]' } catch { return '[地址已隐藏]' }
      }).replace(/[^\s/@]+:[^\s/@]+@/g, '[凭据已隐藏]@').replace(/[\x00-\x1f\x7f]/g, ' ')))
    .filter(Boolean).slice(0, 6).join(' | ').slice(0, 600)
}

export async function updatePlugin (reloadCommands, { force = false } = {}) {
  if (updating) return m.updateBusy
  if (!existsSync(new URL('../.git', import.meta.url))) {
    return m.updateManual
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
    if (branch !== 'main') return m.updateBranch
    if (await git('status', '--porcelain', '--untracked-files=no')) {
      return m.updateDirty
    }

    const before = await git('rev-parse', 'HEAD')
    await git('pull', '--ff-only', '--no-rebase', 'origin', 'main')
    const after = await git('rev-parse', 'HEAD')
    if (before !== after) {
      pendingReload = true
      const changed = await git('diff', '--name-only', before, after, '--', 'index.js', 'src/runtime.js', 'src/update.js', 'src/panel-view.js', 'src/command-patterns.js', 'src/messages.js', 'panel-service/protocol.js')
      restartRequired ||= Boolean(changed)
    }
    if (!pendingReload && !force) {
      return restartRequired
        ? m.updateLatest + ' ' + m.updateRestart
        : m.updateLatest
    }

    try {
      await reloadCommands()
    } catch (error) {
      console.error('[azur-promilia-plugin] 热重载失败', error)
      return m.updateReloadFailed
    }

    pendingReload = false
    return restartRequired
      ? m.updateSuccess + '。' + m.updateRestart
      : m.updateSuccess
  } catch (error) {
    console.error('[azur-promilia-plugin] Git 更新失败', gitErrorSummary(error))
    return m.updateFailed
  } finally {
    updating = false
  }
}
