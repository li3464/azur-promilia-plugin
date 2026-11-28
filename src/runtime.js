import { replyToCommand as initialReply } from './commands.js'

let activeReply = initialReply
let reloadCount = 0

export function replyToCommand (message) {
  return activeReply(message)
}

export async function reloadCommands () {
  const url = new URL('./commands.js', import.meta.url)
  url.searchParams.set('reload', String(++reloadCount))
  const { replyToCommand: nextReply } = await import(url.href)
  if (typeof nextReply !== 'function') {
    throw new TypeError('commands.js does not export replyToCommand')
  }
  activeReply = nextReply
}
