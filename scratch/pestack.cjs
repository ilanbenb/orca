/* oxlint-disable -- throwaway measuring scripts on a branch that is never merged */
// Copies a PE32+ file with a small initial stack commit; the reserve stays as it was.
const fs = require('fs')
const [, , from, to] = process.argv
const b = fs.readFileSync(from)
const opt = b.readUInt32LE(0x3c) + 24
if (b.readUInt16LE(opt) !== 0x20b) throw new Error('not PE32+')
console.log('stack reserve', b.readBigUInt64LE(opt + 72), 'commit', b.readBigUInt64LE(opt + 80))
b.writeBigUInt64LE(65536n, opt + 80)
fs.writeFileSync(to, b)
