import { mkdir, copyFile, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const project = fileURLToPath(new URL('..', import.meta.url))
const target = resolve(project, process.env.CARGO_TARGET_DIR || 'src-tauri/target')
const delivery = resolve(project, 'release')
const { productName } = JSON.parse(await readFile(resolve(project, 'src-tauri/tauri.conf.json'), 'utf8'))
const portable = resolve(delivery, productName + '.exe')
await mkdir(delivery, { recursive: true })
await copyFile(resolve(target, 'release/gap-workbench.exe'), portable)
console.log(portable)
