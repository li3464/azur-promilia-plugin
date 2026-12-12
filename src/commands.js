import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fromExport, panelUrl, validUid, validateProfile } from '../panel-service/protocol.js?panel=4'
import {
  accountCommand, help, importData, panelTarget, query, roster, showUid, splitCommand
} from './command-patterns.js?import=1'
const reloadVersion = new URL(import.meta.url).search
const { makePanelView } = await import('./panel-view.js' + reloadVersion)
const { privateFile, readPrivateFile } = await import('./qq-file.js' + reloadVersion)
const { helpGroups, messages: m, shortcutNote } = await import('./messages.js' + reloadVersion)

const pluginName = basename(fileURLToPath(new URL('../', import.meta.url)))
const characters = JSON.parse(readFileSync(new URL('../data/characters.json', import.meta.url), 'utf8'))
const { builds, icons = {} } = JSON.parse(readFileSync(new URL('../data/wiki.json', import.meta.url), 'utf8'))
const charactersByName = new Map(characters.map(character => [character.name, character]))
const equipmentCategories = { weapons: '武器', spirits: '灵子', equipment: '装备' }
const wiki = 'https://wiki.biligame.com/ap/'
const listPage = wiki + encodeURIComponent('角色图鉴')
const guidePage = wiki + encodeURIComponent('攻略')

export { infoRules as commands } from './command-patterns.js'

const lookup = new Map(characters.flatMap(character =>
  [character.name, ...character.aliases].map(name => [name, character])
))

const guideNote = '攻略可能基于旧版本，请以游戏内数据为准。'

function teamMembers (team, character) {
  return team.members.map(name => {
    const member = charactersByName.get(name)
    return { name, role: member.role, detail: member.elements.join(' / '), lead: name === character.name, image: member.portrait }
  })
}

function buildGuide (character, options) {
  return {
    subtitle: options.subtitle,
    overview: options.summary,
    team: teamMembers(options.teams[0], character),
    teamNote: options.teams[0].detail,
    steps: options.steps,
    sourceLabel: options.note
  }
}

function createCard (kind, heading, details) {
  // Miao-Yunzai's file URL treats percent signs in screenshot filenames as escapes.
  // Keep title safe for the saveId construction in older running plugin versions, too.
  const title = createHash('sha256').update(heading).digest('hex').slice(0, 12)
  return { kind, title, heading, ...details }
}

// Match account actions separately so refresh and list aliases never become role names.
const listActions = /^(?:面板角色|角色面板|面板)(?:列表)?$/
const refreshActions = /^(?:更新面板|面板更新)$/
const accountKey = qq => 'azur-promilia:account:' + qq

function accountList (known, active, summary) {
  const entries = known.map((uid, index) => ({
    title: (index + 1) + '. ' + uid,
    command: uid === active ? '☑ 当前使用' : '已绑定'
  }))
  return {
    text: [summary, entries.length ? m.uidHeading : m.bind,
      ...entries.map(entry => entry.title + ' · ' + entry.command), entries.length ? m.uidHint : ''].filter(Boolean).join('\n'),
    card: entries.length ? createCard('panel', m.uidHeading, {
      title: createHash('sha256').update(JSON.stringify([entries, summary])).digest('hex').slice(0, 16),
      entries, note: summary, hint: m.uidHint
    }) : undefined
  }
}

async function changeAccount (redis, key, action, target) {
  const saved = await redis.hGetAll(key)
  const known = [...new Set([...(saved.uids || '').split(','), saved.uid].filter(validUid))]
  let active = validUid(saved.uid) ? saved.uid : known[0]
  if (!action) return accountList(known, active)
  const save = () => redis.hSet(key, { uid: active, uids: known.join(',') })
  if (action === '绑定') {
    const exists = known.includes(target)
    if (!exists) known.push(target)
    if (active !== target || !exists) {
      active = target
      await save()
    }
    return accountList(known, active, exists ? m.alreadyBound(active) : m.bound(active))
  }
  if (!known.length) return { text: m.bind }
  if (target && !known.includes(target)) return { text: m.notBound }
  if (action === '切换') {
    if (!target && known.length === 1) return accountList(known, active, m.onlyUid(active))
    active = target || known[(known.indexOf(active) + 1) % known.length]
    await save()
    return accountList(known, active, m.switched(active))
  }
  const removed = target || active
  known.splice(known.indexOf(removed), 1)
  if (!known.length) {
    if (saved.importedAt) await redis.hSet(key, { uid: '', uids: '' })
    else await redis.del(key)
  } else {
    if (active === removed) active = known[0]
    await save()
  }
  return accountList(known, active, m.removed(removed))
}

const refreshCooldown = 20_000
const refreshHistory = new Map()
const refreshing = new Set()

async function refreshSnapshot (key, fetchProfile) {
  const previous = refreshHistory.get(key)
  const remaining = (previous?.time ?? 0) + refreshCooldown - Date.now()
  if (refreshing.has(key)) return { text: m.refreshing }
  if (previous && remaining > 0) return { text: m.cooldown(Math.ceil(remaining / 1000)) }
  refreshing.add(key)
  try {
    const result = await fetchProfile()
    if (!result.profile) return result
    const signature = createHash('sha256').update(JSON.stringify(result.profile)).digest('hex')
    refreshHistory.delete(key)
    refreshHistory.set(key, { time: Date.now(), signature })
    if (refreshHistory.size > 1024) refreshHistory.delete(refreshHistory.keys().next().value)
    return { ...result, unchanged: previous?.signature === signature }
  } finally {
    refreshing.delete(key)
  }
}

async function applyImportedBinding (redis, qq, refresh) {
  const key = accountKey(qq)
  const current = await redis.hGet(key, 'uid')
  if (validUid(current) && !refresh) return current
  const { AZUR_PANEL_URL, AZUR_PANEL_READ_TOKEN } = process.env
  if (!AZUR_PANEL_URL || !AZUR_PANEL_READ_TOKEN) return current
  let binding
  try {
    const url = new URL('/v1/bindings/' + qq, panelUrl(AZUR_PANEL_URL))
    const response = await fetch(url, {
      headers: { authorization: 'Bearer ' + AZUR_PANEL_READ_TOKEN },
      redirect: 'error', signal: AbortSignal.timeout(3500)
    })
    if (!response.ok) return current
    binding = await response.json()
  } catch {
    return current
  }
  if (!validUid(binding?.activeUid) || !Array.isArray(binding.uids) ||
      !Number.isFinite(Date.parse(binding.updatedAt))) return current
  const latest = await redis.hGetAll(key)
  if (Date.parse(latest.importedAt) >= Date.parse(binding.updatedAt)) return latest.uid
  const uids = [...new Set([...(latest.uids || '').split(','), latest.uid, ...binding.uids, binding.activeUid].filter(validUid))]
  const active = refresh || !validUid(latest.uid) ? binding.activeUid : latest.uid
  await redis.hSet(key, { uid: active, uids: uids.join(','), importedAt: binding.updatedAt })
  return active
}

const pendingFiles = new Map()
const importingFiles = new Set()

function expectFile (qq) {
  const now = Date.now()
  for (const [user, until] of pendingFiles) {
    if (until <= now) pendingFiles.delete(user)
  }
  pendingFiles.delete(qq)
  pendingFiles.set(qq, now + 10 * 60_000)
  if (pendingFiles.size > 4096) pendingFiles.delete(pendingFiles.keys().next().value)
}

async function requestImportTicket (qq) {
  const { AZUR_PANEL_URL, AZUR_PANEL_TICKET_TOKEN } = process.env
  if (!AZUR_PANEL_TICKET_TOKEN) return { text: m.importNotConfigured }
  try {
    const base = panelUrl(AZUR_PANEL_URL)
    const response = await fetch(new URL('/v1/import-tickets', base), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { authorization: 'Bearer ' + AZUR_PANEL_TICKET_TOKEN, 'content-type': 'application/json' },
      body: JSON.stringify({ qq })
    })
    if (response.status === 503) return { text: m.importNotConfigured }
    if (!response.ok) return { text: m.importFailed }
    const { ticket } = await response.json()
    if (!/^[\w-]{1,160}\.[\w-]{43}$/.test(ticket)) return { text: m.importFailed }
    return { base, ticket }
  } catch {
    return { text: m.importFailed }
  }
}

async function uploadPrivateProfile (qq, profile) {
  const { base, ticket, text } = await requestImportTicket(qq)
  if (!ticket) return { text }
  try {
    const response = await fetch(new URL('/v1/import', base), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { 'x-azur-ticket': ticket, 'content-type': 'application/json' },
      body: JSON.stringify(profile)
    })
    if (response.status === 409) return { text: m.importConflict }
    if (!response.ok || (await response.json()).uid !== profile.uid) return { text: m.importUploadFailed }
  } catch {
    return { text: m.importUploadFailed }
  }
  pendingFiles.delete(qq)
  let bindingPending = false
  try {
    const redis = globalThis.redis
    const active = await applyImportedBinding(redis, qq, true)
    if (active !== profile.uid) {
      const key = accountKey(qq)
      const saved = await redis.hGetAll(key)
      const uids = [...new Set([...(saved.uids || '').split(','), saved.uid, profile.uid].filter(validUid))]
      await redis.hSet(key, { uid: profile.uid, uids: uids.join(',') })
    }
  } catch {
    bindingPending = true
  }
  return panelReply(profile, '', false, false, m.importSuccess(profile, bindingPending))
}

export async function handlePrivateFile (event) {
  const file = privateFile(event)
  const qq = String(event.user_id ?? '')
  if (!file || !validUid(qq)) return false
  const waiting = (pendingFiles.get(qq) || 0) > Date.now()
  const handled = async reply => {
    try {
      await sendReply(event, reply)
    } catch {
      console.warn('[azur-promilia-plugin] 私聊导入回复发送失败')
    }
    return 'return'
  }
  if (!/\.json$/i.test(file.name || '')) return waiting ? handled({ text: m.importJsonOnly }) : false
  if (importingFiles.has(qq) || importingFiles.size >= 4) return waiting ? handled({ text: m.importBusy }) : false
  importingFiles.add(qq)
  try {
    let raw
    try {
      raw = (await readPrivateFile(event, file)).replace(/^\uFEFF/, '')
    } catch (error) {
      if (error.code === 'file_size') return await handled({ text: m.importFileSize })
      return waiting ? await handled({ text: m.importDownloadFailed }) : false
    }
    let input
    try {
      input = JSON.parse(raw)
    } catch {
      return (waiting || /"format"\s*:\s*"yoyo-data"/.test(raw))
        ? await handled({ text: m.importInvalidJson }) : false
    }
    if (input?.format !== 'yoyo-data' && !waiting) return false
    let profile
    try {
      profile = fromExport(input)
    } catch (error) {
      return await handled({ text: m.importInvalidExport(error.message) })
    }
    return await handled(await uploadPrivateProfile(qq, profile))
  } finally {
    importingFiles.delete(qq)
  }
}

async function replyImport (event) {
  const qq = String(event.user_id ?? '')
  if (!validUid(qq)) return event.reply(m.importFailed)
  if (!event.isGroup && event.message_type !== 'group') expectFile(qq)
  const { AZUR_PANEL_URL, AZUR_PANEL_PUBLIC_URL, AZUR_PANEL_TICKET_TOKEN } = process.env
  const group = event.isGroup || event.message_type === 'group'
  if (!AZUR_PANEL_TICKET_TOKEN) return event.reply(m.importNotConfigured)
  let publicBase
  try {
    publicBase = panelUrl(AZUR_PANEL_PUBLIC_URL || AZUR_PANEL_URL)
    if (publicBase.protocol !== 'https:' || /^(localhost|127(?:\.\d+){3}|\[::1\])$/i.test(publicBase.hostname)) throw new Error()
  } catch {
    return event.reply(group ? m.importPrivate : m.importFileGuide)
  }
  let send = message => event.reply(message)
  if (group) {
    const bot = event.bot || globalThis.Bot
    let friend
    try { friend = await bot?.pickFriend?.(event.user_id) } catch {}
    if (!friend?.sendMsg) return event.reply(m.importPrivate)
    send = message => friend.sendMsg(message)
  }
  const { ticket, text } = await requestImportTicket(qq)
  if (!ticket) return event.reply(text)
  const link = new URL('/import', publicBase)
  link.hash = 'ticket=' + ticket
  const messages = [m.importIntro, link.href, m.importSteps + '\n\n' + m.importFileGuide]
  try {
    const bot = event.bot || globalThis.Bot
    const maker = typeof event.makeForwardMsg === 'function' ? event : bot
    let forward
    try {
      forward = await maker?.makeForwardMsg?.(messages.map(message => ({
        user_id: event.self_id, nickname: '星原面板', message
      })))
    } catch {}
    await send(forward || messages.join('\n\n'))
  } catch {
    return event.reply(group ? m.importPrivate : m.importFailed)
  }
  if (group) return event.reply(m.importSent)
}

async function accountReply (event, { body: message, shortcut }) {
  const account = accountCommand.exec(message)
  const showAccount = showUid.test(message)
  const panel = panelTarget.exec(message)
  if (!(account || showAccount || panel)) return
  const owner = String(event.user_id ?? '')
  const redis = globalThis.redis
  if (account || showAccount) {
    const [, action, raw = ''] = account || []
    const target = raw.trim()
    if (shortcut && target && !/^\d+$/.test(target) && !/^uid\b/i.test(message.slice(action.length).trimStart())) return
    if ((action === '绑定' || target) && !validUid(target)) {
      return { text: m.invalidUid }
    }
    if (!validUid(owner) || !redis) return { text: m.accountUnavailable }
    try {
      if (showAccount) await applyImportedBinding(redis, owner, false)
      return await changeAccount(redis, accountKey(owner), action, target)
    } catch {
      return { text: m.accountUnavailable }
    }
  }

  const [, action, explicitUid] = panel
  const refresh = refreshActions.test(action)
  const queryName = refresh || listActions.test(action) ? '' : action.replace(/(?:面板|面版|详情|详细)$/, '').trim()
  if (queryName && !lookup.has(queryName)) {
    return shortcut ? undefined : { text: m.unknownRole(queryName) }
  }
  let uid = explicitUid
  if (!uid) {
    const mentions = Array.isArray(event.message) ? event.message.filter(segment =>
      segment.type === 'at' && String(segment.qq) !== String(event.self_id)) : []
    const mentioned = mentions[0]?.qq ?? (!event.atBot ? event.at : undefined)
    if (mentions.length > 1 || (mentioned != null && !validUid(String(mentioned)))) {
      return { text: m.mentionOne }
    }
    const qq = mentioned == null ? owner : String(mentioned)
    if (!validUid(qq) || !redis) return { text: m.accountUnavailable }
    try {
      uid = await applyImportedBinding(redis, qq, refresh && mentioned == null)
    } catch {
      return { text: m.accountUnavailable }
    }
    if (!uid) return { text: mentioned == null ? m.bind : m.mentionUnbound }
  }
  if (!validUid(uid)) return { text: m.invalidUid }
  const fetchProfile = () => readSnapshot(uid)
  const result = refresh ? await refreshSnapshot(JSON.stringify([owner, uid]), fetchProfile) : await fetchProfile()
  if (!result.profile) return result
  return panelReply(result.profile, queryName, refresh, result.unchanged)
}

async function readSnapshot (uid) {
  const { AZUR_PANEL_URL, AZUR_PANEL_READ_TOKEN } = process.env
  if (!AZUR_PANEL_URL || !AZUR_PANEL_READ_TOKEN) {
    return { text: m.serviceUnconfigured }
  }
  let base
  try {
    base = panelUrl(AZUR_PANEL_URL)
  } catch {
    return { text: m.serviceAddress }
  }

  let response
  try {
    response = await fetch(new URL('/v1/profiles/' + uid, base), {
      headers: { authorization: 'Bearer ' + AZUR_PANEL_READ_TOKEN },
      redirect: 'error',
      signal: AbortSignal.timeout(8000)
    })
  } catch {
    return { text: m.serviceUnavailable }
  }
  if (response.status === 401 || response.status === 403) {
    return { text: m.serviceAuth }
  }
  if (response.status === 404) return { text: m.noPanel }
  if (!response.ok) return { text: m.serviceError }

  try {
    const data = await response.json()
    if (validUid(data?.uid) && data.uid !== uid) return { text: m.wrongSnapshot }
    return { profile: validateProfile(data, uid) }
  } catch {
    return { text: m.badSnapshot }
  }
}

function panelReply (profile, queryName, refresh, unchanged, importSummary) {
  const name = lookup.get(queryName)?.name || queryName
  const row = profile.characters.find(character => character.name === name)
  if (queryName && !row) return { text: m.noRole(name) }
  const entries = row
    ? [{ title: '等级', command: String(row.level) },
      ...row.fields.map(field => ({ title: field.label, command: field.value }))]
    : profile.characters.map(character => ({ title: character.name, command: character.level + ' 级' }))
  const time = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'short'
  }).format(new Date(profile.observedAt))
  const note = (profile.timeSource === 'sync' ? '同步时间' : '快照时间') + ' · ' + time + '（北京时间）'
  const summary = importSummary || (refresh
    ? unchanged ? m.unchanged : m.refreshed(profile.characters.map(character => character.name))
    : '')
  const player = makePanelView(profile, row, charactersByName, icons, builds)
  const source = m.source
  const hint = row ? m.detailHint : m.detail
  const heading = row ? row.name + ' · 角色面板' : m.panelHeading
  return {
    text: [heading, summary, note, ...entries.map(entry => entry.title + '：' + entry.command),
      ...(row?.skills || []).map(skill => '技能 ' + (skill.slot ? '槽位 ' + skill.slot : '#' + skill.id) + ' Lv.' + skill.level), source, hint].filter(Boolean).join('\n'),
    card: createCard('panel', heading, {
      title: createHash('sha256').update(JSON.stringify([profile.uid, row?.id, profile.observedAt, row || profile.characters, summary])).digest('hex').slice(0, 16),
      entries, note, hint, summary, source, player
    })
  }
}

export async function handleQuery (event) {
  const command = splitCommand(event.msg)
  if (!command) return false
  if (importData.test(command.body)) {
    await replyImport(event)
    return true
  }
  const reply = await accountReply(event, command) ?? guideReply(command)
  if (!reply) return false
  await sendReply(event, reply)
  return true
}

async function sendReply (event, reply) {
  let image
  if (reply.card && event.runtime?.render) {
    try {
      const saveId = `${reply.card.kind}-${reply.card.title}`
      image = await event.runtime.render(pluginName, 'card', { ...reply.card, saveId }, { retType: 'base64' })
    } catch (error) {
      console.warn('[azur-promilia-plugin] 图片渲染失败', error)
    }
  }

  if (image) await event.reply(reply.link ? [image, '\n' + reply.link] : image)
  else if (reply.text) await event.reply(reply.text)
}

export function replyToCommand (message) {
  const command = splitCommand(message)
  return command && guideReply(command)
}

function guideReply ({ body, shortcut }) {
  if (help.test(body)) {
    return {
      text: ['蓝色星原：旅谣', shortcutNote, ...helpGroups.flatMap(group => [group.title, ...group.entries.map(entry => entry.command)])].join('\n'),
      card: createCard('help', '指令手册', { groups: helpGroups, shortcutNote })
    }
  }

  if (roster.test(body)) {
    return {
      text: ['已收录角色', characters.map(character => character.name).join('、'), '完整角色图鉴', listPage].join('\n'),
      card: createCard('roster', '角色名录', { entries: characters }),
      link: listPage
    }
  }

  const match = query.exec(body)
  if (!match) return undefined

  const [, requestedName, action] = match
  const name = requestedName.trim()
  const character = lookup.get(name)
  if (!character) {
    if (shortcut) return
    return { text: [`暂未收录「${name}」。`, '可以发送 #星原角色列表，或查看完整角色图鉴。', listPage].join('\n') }
  }

  if (action === '攻略') {
    const options = builds[character.name]
    if (options) {
      return {
        card: createCard('guide', character.name, {
          character,
          build: character.guideCard || buildGuide(character, options),
          options,
          equipmentGroups: Object.entries(equipmentCategories).map(([key, label]) => ({
            key,
            label,
            items: options[key].map(item => ({ ...item, image: icons[item.name] }))
          })),
          alternateTeams: options.teams.slice(1).map(team => ({
            ...team,
            portraits: teamMembers(team, character)
          }))
        })
      }
    }

    if (!character.guide) {
      return { text: [`${character.name} 暂未收录专属攻略。`, 'BWIKI 攻略目录', guidePage].join('\n') }
    }

    const link = wiki + encodeURIComponent(character.guide)
    return {
      text: [`${character.name}｜BWIKI 攻略`, link, guideNote].join('\n'),
      card: createCard('guide', character.name, { character, note: guideNote }),
      link
    }
  }

  const link = character.profileUrl || wiki + encodeURIComponent(character.name)
  return {
    text: [
      `${character.name}｜${character.rarity} 星`,
      `元素：${character.elements.join('、')}`,
      `职业：${character.role}`,
      '完整资料见 BWIKI',
      link
    ].join('\n'),
    card: createCard('character', character.name, { character }),
    link
  }
}
