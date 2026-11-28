import { handleQuery as initialHandler } from './commands.js'

let activeHandler = initialHandler
let reloadCount = 0

export function handleQuery (event) {
  return activeHandler(event)
}

export async function reloadCommands () {
  const url = new URL('./commands.js', import.meta.url)
  url.searchParams.set('reload', String(++reloadCount))
  const { handleQuery: nextHandler } = await import(url.href)
  if (typeof nextHandler !== 'function') {
    throw new TypeError('commands.js does not export handleQuery')
  }
  activeHandler = nextHandler
}
