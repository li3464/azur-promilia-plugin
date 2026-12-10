import * as initialHandlers from './commands.js'

let activeHandlers = initialHandlers
let reloadCount = 0

export function handleQuery (event) {
  return activeHandlers.handleQuery(event)
}

export function handlePrivateFile (event) {
  return activeHandlers.handlePrivateFile(event)
}

export async function reloadCommands () {
  const url = new URL('./commands.js', import.meta.url)
  url.searchParams.set('reload', String(++reloadCount))
  const next = await import(url.href)
  if (typeof next.handleQuery !== 'function' || typeof next.handlePrivateFile !== 'function') {
    throw new TypeError('commands.js is missing a query or file handler')
  }
  activeHandlers = next
}
