// Run on the publisher's Mac with the exact app and DMG produced by the build.
// The private key lives outside the checkout and is never passed to the client.
import {createHash,sign} from 'node:crypto'
import fs from 'node:fs'
import {homedir} from 'node:os'
import {basename,join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {channel,installed} from '../updates/channel.mjs'
import {bundleHash,dmg,verifyTicket,validate} from '../updates/mac.mjs'

const [bundle,file]=process.argv.slice(2).map(arg=>resolve(arg))
assert.equal(process.platform,'darwin')
assert.equal(basename(file),dmg)
const root=join(bundle,'Contents/Resources/app')
const release=installed(root)
assert.ok(release)
const {build}=release
const cdhash=await bundleHash(bundle)
await validate(bundle,{build,cdhash})
const key=join(homedir(),'.config/dsh-workbench-publisher/release-ed25519.pem')
assert.equal(fs.statSync(key).mode&0o077,0)
const digest=createHash('sha256')
let size=0
for await(const part of fs.createReadStream(file)){digest.update(part);size+=part.length}
const sha256=digest.digest('hex')
const payload=JSON.stringify({channel,build,name:dmg,size,sha256,cdhash})
const signature=sign(null,Buffer.from(payload),fs.readFileSync(key)).toString('base64')
const envelope=JSON.stringify({payload,signature})+'\n'
verifyTicket(envelope,build)
fs.writeFileSync(file+'.json',envelope,{flag:'wx'})
console.log('Signed preview',build,dmg,sha256)
