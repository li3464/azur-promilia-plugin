import { cp, mkdir } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const output = process.argv[2]
  ? pathToFileURL(resolve(process.argv[2]) + sep)
  : new URL('./dist/', import.meta.url)
await mkdir(new URL('data/', output), { recursive: true })
for (const name of ['index.html', 'styles.css', 'app.js']) {
  await cp(new URL(name, import.meta.url), new URL(name, output))
}
for (const name of ['characters.json', 'wiki.json']) {
  await cp(new URL('../data/' + name, import.meta.url), new URL('data/' + name, output))
}
