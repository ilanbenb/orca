/* oxlint-disable -- throwaway proof scripts on a branch that is never merged */
// jd.mjs SCENARIO... : packaged proof for the downloaded JIT daemon. App lives at W/app/Orca and is swapped to "update" it.
import {
  appProcs,
  start as st,
  quit,
  clean,
  cj,
  pidrec,
  hostpid,
  alive,
  exe,
  W,
  sleep,
  waitFor,
  cli
} from './drv.mjs'
import fs from 'node:fs'
import http from 'node:http'
import { zstdCompressSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
const h = W + '/h/jd',
  C = h + '/.config/orca',
  APP = W + '/app/Orca'
process.env.APPDIR_T = APP
export const use = (v) => {
  fs.mkdirSync(W + '/app', { recursive: true })
  fs.rmSync(APP, { recursive: true, force: true })
  execFileSync('cp', ['-a', '--reflink=auto', `${W}/v/${v}/opt/Orca`, APP])
  log('app is now', v)
}
const T0 = Date.now(),
  log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(1).padStart(6), ...a)
let bad = 0
export const ok = (n, c, x = '') => {
  if (!c) bad++
  log(c ? 'PASS' : 'FAIL', n, x)
}
export const srv = { ver: '1.4.323', hits: [], mode: 'ok', port: 0 }
const s = http.createServer((q, r) => {
  srv.hits.push(q.url)
  const f = `${W}/ddrt/rel-${srv.ver}/orca-daemon-runtime-linux-${process.arch}.zst`
  if (srv.mode === '404') {
    r.writeHead(404)
    return r.end()
  }
  if (srv.mode === 'hang' || srv.mode === 'oldver' || srv.mode === 'body') {
    const b =
        srv.mode === 'body'
          ? srv.body
          : srv.mode === 'hang'
            ? Buffer.from('#!/bin/sh\nexec sleep 600\n')
            : fs.readFileSync(`${W}/ddrt/rel-1.4.324/orca-daemon-runtime`),
      z = zstdCompressSync(b),
      d = (x) => createHash('sha256').update(x).digest('hex')
    return r.end(q.url.endsWith('.sha256') ? `${d(z)}  a\n${d(b)}  b\n` : z)
  }
  if (q.url.endsWith('.sha256'))
    return r.end(
      srv.mode === 'badsum'
        ? fs.readFileSync(f + '.sha256', 'utf8').replace(/^./, (c) => (c === '0' ? '1' : '0'))
        : fs.readFileSync(f + '.sha256')
    )
  r.writeHead(200, { 'content-length': fs.statSync(f).size })
  fs.createReadStream(f).pipe(r)
})
await new Promise((r) => s.listen(0, '127.0.0.1', r))
srv.port = s.address().port
export const policy = (o, shared) => {
  const wr = (n, v) => fs.writeFileSync(`${C}/${n}`, JSON.stringify(v))
  wr('bun-aot-staged-helpers-policy-stable.json', { revision: 999, helpers: o })
  if (shared)
    wr('bun-aot-policy-v2-stable.json', {
      revision: 999,
      rolloutPercent: 0,
      platforms: { linux: 100 },
      ...shared
    })
}
export const ON = { 'linux-daemon-v2': { rolloutPercent: 0 } },
  KILL = { 'linux-daemon-v2': { killSwitch: true, rolloutPercent: 0 } }
export const jit = (v) => `${C}/runtime/bun-aot/${v}/orca-daemon-runtime`,
  has = (v) => fs.existsSync(jit(v))
export const kind = () => {
  const r = pidrec(h)
  return r && alive(r.pid)
    ? /orca-daemon-runtime/.test(exe(r.pid))
      ? 'JIT'
      : /orca-ide/.test(exe(r.pid))
        ? 'NODE'
        : exe(r.pid)
    : 'none'
}
export const fresh = () => {
  clean(h)
  fs.rmSync(h, { recursive: true, force: true })
  fs.cpSync(W + '/h/base', C, { recursive: true })
  fs.mkdirSync(h + '/orca/projects/Home', { recursive: true })
}
export const start = async (o = {}) => {
  const a = await st(h, APP + '/orca-ide', null, {
    extra: { ORCA_DAEMON_JIT_RUNTIME_URL: `http://127.0.0.1:${srv.port}/f.zst`, ...o }
  })
  a.ms = Date.now() - a.t0
  return a
}
export const terms = () => cj(h, 'terminal', 'list').result?.terminals ?? []
export const ready = () => waitFor(() => terms().find((x) => x.connected && x.writable), 30000)
export const say = async (t, m) => {
  cj(
    h,
    'terminal',
    'send',
    '--terminal',
    t.handle,
    '--text',
    `echo ${m}-$((6*7))-$$-$KEEP`,
    '--enter'
  )
  return waitFor(() => {
    const o = JSON.stringify(cj(h, 'terminal', 'read', '--terminal', t.handle))
    return new RegExp(m + '-42-(\\d+)-(\\w*)').exec(o)?.slice(1).join(':')
  }, 10000)
}
export const mark = async (t) => {
  cj(h, 'terminal', 'send', '--terminal', t.handle, '--text', 'export KEEP=survivor', '--enter')
  await sleep(500)
  return say(t, 'M' + (Date.now() % 1e6))
}
export const stop = async (a) => {
  await quit(a)
  await sleep(1000)
}
export const logs = (a) =>
  fs
    .readFileSync(a.log, 'utf8')
    .split('\n')
    .filter((l) => /daemon-jit|Bun AOT|\[daemon\]/.test(l))
    .map((l) => l.slice(0, 220))
const S = {}
S.base = async () => {
  fs.mkdirSync(W + '/h', { recursive: true })
  clean(h)
  fs.rmSync(h, { recursive: true, force: true })
  fs.mkdirSync(h, { recursive: true })
  const a = await st(h, APP + '/orca-ide', null)
  await sleep(20000)
  log('daemon', kind(), JSON.stringify(terms()).slice(0, 300))
  await stop(a)
  clean(h)
  await sleep(500)
  for (const f of fs.readdirSync(C)) log(' ', f)
  fs.rmSync(C + '/daemon', { recursive: true, force: true })
  for (const f of ['SingletonLock', 'SingletonCookie', 'SingletonSocket', 'DevToolsActivePort'])
    fs.rmSync(C + '/' + f, { force: true })
  fs.rmSync(W + '/h/base', { recursive: true, force: true })
  fs.cpSync(C, W + '/h/base', { recursive: true, filter: (s) => !fs.lstatSync(s).isSocket() })
}

const v3 = '1.4.323',
  v4 = '1.4.324'
const inst = (v = v3, ms = 90000) => waitFor(() => has(v), ms)
const flow = async (t) => {
  const r = await say(t, 'P' + (Date.now() % 1e6))
  return r
}
S.fresh = async () => {
  log('## fresh start, opted in, nothing on disk')
  srv.mode = 'ok'
  srv.ver = v3
  fresh()
  policy(ON)
  let a = await start()
  ok('first daemon is Node', kind() === 'NODE', kind() + ' ready ' + a.ms + 'ms')
  let t = await ready()
  const m = await mark(t)
  const pid = pidrec(h).pid
  ok('downloads by itself', await inst(), JSON.stringify(srv.hits))
  await sleep(1500)
  ok('running daemon untouched', pidrec(h).pid === pid && kind() === 'NODE')
  ok('terminal still answers', (await flow(t)) === m, m)
  ok(
    'no temp files left',
    !/tmp/.test(fs.readdirSync(C + '/runtime/bun-aot/' + v3).join()),
    fs.readdirSync(C + '/runtime/bun-aot/' + v3).join()
  )
  await stop(a)
  a = await start()
  t = await ready()
  ok('reopen keeps the shell', (await flow(t)) === m, kind())
  await stop(a)
  process.kill(pidrec(h).pid, 'SIGTERM')
  await sleep(2500)
  log('daemon ended:', kind())
  a = await start()
  t = await ready()
  ok('next daemon is the JIT one', kind() === 'JIT', kind() + ' ready ' + a.ms + 'ms')
  log(logs(a).join('\n'))
  const e = fs
    .readFileSync(`/proc/${pidrec(h).pid}/environ`, 'utf8')
    .split('\0')
    .filter((x) => /^BUN|JSC/.test(x))
  log('daemon env', e.join(' '))
  cj(
    h,
    'terminal',
    'send',
    '--terminal',
    t.handle,
    '--text',
    'env | grep -cE "^BUN|JSC" ; echo E',
    '--enter'
  )
  await sleep(800)
  log('shell env', JSON.stringify(cj(h, 'terminal', 'read', '--terminal', t.handle)).slice(-300))
  S.a = a
  S.t = t
}
S.crash = async () => {
  log('## daemon crash with a terminal open')
  const a = S.a,
    t0 = S.t
  const m = await mark(t0),
    p = pidrec(h).pid
  process.kill(p, 'SIGKILL')
  const back = await waitFor(() => pidrec(h)?.pid !== p && kind() !== 'none', 20000)
  await sleep(2000)
  const t = await ready()
  const r = t && (await flow(t))
  ok('new daemon is the JIT one', back && kind() === 'JIT', kind())
  ok('a terminal answers', !!r, `before ${m} after ${r}`)
  S.t = t
}
S.node = async () => {
  log('## same crash on Node, for comparison')
  fresh()
  policy(KILL)
  const a = await start()
  const t0 = await ready()
  const m = await mark(t0),
    p = pidrec(h).pid
  process.kill(p, 'SIGKILL')
  await waitFor(() => pidrec(h)?.pid !== p && kind() !== 'none', 20000)
  await sleep(2000)
  const t = await ready()
  log(kind(), `before ${m} after ${t && (await flow(t))}`)
  await stop(a)
}
S.kill = async () => {
  log('## kill switch with a JIT daemon live')
  const a = S.a
  const m = await mark(S.t),
    p = pidrec(h).pid
  await stop(a)
  policy(KILL)
  let b = await start()
  let t = await ready()
  ok(
    'live JIT daemon and shell stay',
    kind() === 'JIT' && pidrec(h).pid === p && (await flow(t)) === m
  )
  await sleep(63000)
  ok('its file stays while it runs', has(v3))
  await stop(b)
  process.kill(p, 'SIGTERM')
  await sleep(2500)
  b = await start()
  t = await ready()
  ok('next daemon is Node', kind() === 'NODE', kind())
  ok('file cleaned once unused', await waitFor(() => !has(v3), 65000))
  ok('Node terminal answers', !!(await flow(t)))
  await stop(b)
}
S.allkill = async () => {
  log('## global kill switch and opt-out')
  for (const n of ['global kill', 'opt-out']) {
    fresh()
    policy(ON)
    seed(v3)
    let a = await start()
    await ready()
    ok(n + ': starts on JIT', kind() === 'JIT', kind())
    const p = pidrec(h).pid
    if (n === 'opt-out')
      await setting({ experimentalBunAotRuntimeOptOut: true, experimentalBunAotRuntime: false })
    await stop(a)
    if (n !== 'opt-out') policy(ON, { killSwitch: true })
    a = await start()
    let t = await ready()
    ok(n + ': live daemon stays', kind() === 'JIT' && pidrec(h).pid === p && !!(await flow(t)))
    await stop(a)
    process.kill(p, 'SIGTERM')
    await sleep(2500)
    a = await start()
    t = await ready()
    ok(n + ': next is Node', kind() === 'NODE')
    ok(n + ': file cleaned', await waitFor(() => !has(v3), 80000))
    await stop(a)
  }
}
const chk = (v) => {
  const f = jit(v),
    i = fs.statSync(f)
  fs.writeFileSync(f + '.checked', [f, i.dev, i.ino, i.size, i.mtimeMs].join('\0'))
}
const seed = (v) => {
  fs.mkdirSync(`${C}/runtime/bun-aot/${v}`, { recursive: true })
  fs.copyFileSync(`${W}/ddrt/rel-${v}/orca-daemon-runtime`, jit(v))
  fs.chmodSync(jit(v), 0o755)
  chk(v)
}
export const evalApp = async (e) => {
  const port = fs.readFileSync(C + '/DevToolsActivePort', 'utf8').split('\n')[0]
  const pg = await waitFor(
      async () =>
        (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(
          (x) => x.type === 'page'
        ),
      10000
    ),
    ws = new WebSocket(pg.webSocketDebuggerUrl)
  await new Promise((r) => (ws.onopen = r))
  const r = await new Promise((r) => {
    ws.onmessage = (m) => r(JSON.parse(m.data))
    ws.send(
      JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: { expression: e, awaitPromise: true, returnByValue: true }
      })
    )
  })
  ws.close()
  return r.result.exceptionDetails
    ? 'ERR ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300)
    : r.result.result?.value
}
const setting = async (o) => {
  const r = await evalApp(
    `window.api.settings.set(${JSON.stringify(o)}).then(()=>window.api.settings.get()).then(s=>JSON.stringify([s.experimentalBunAotRuntime,s.experimentalBunAotRuntimeOptOut]))`
  )
  log('settings now', r)
}
S.optin = async () => {
  fresh()
  const a = await start()
  await ready()
  await setting({ experimentalBunAotRuntime: true })
  await sleep(2000)
  await stop(a)
  clean(h)
  await sleep(500)
  fs.rmSync(C + '/daemon', { recursive: true, force: true })
  for (const f of ['SingletonLock', 'SingletonCookie', 'SingletonSocket', 'DevToolsActivePort'])
    fs.rmSync(C + '/' + f, { force: true })
  fs.rmSync(W + '/h/base', { recursive: true, force: true })
  fs.cpSync(C, W + '/h/base', { recursive: true, filter: (s) => !fs.lstatSync(s).isSocket() })
}
S.fallback = async () => {
  log('## broken files on disk')
  const forms = {
    truncated: () => fs.truncateSync(jit(v3), 4e6),
    empty: () => fs.truncateSync(jit(v3), 0),
    'exits at once': () => fs.writeFileSync(jit(v3), '#!/bin/sh\nexit 3\n', { mode: 0o755 }),
    'not executable': () => fs.chmodSync(jit(v3), 0o644),
    hangs: () => fs.writeFileSync(jit(v3), '#!/bin/sh\nexec sleep 600\n', { mode: 0o755 }),
    'checked, then exits at once': () => {
      fs.writeFileSync(jit(v3), '#!/bin/sh\nexit 3\n')
      chk(v3)
    },
    'checked, then hangs': () => {
      fs.writeFileSync(jit(v3), '#!/bin/sh\nexec sleep 600\n')
      chk(v3)
    }
  }
  for (const [n, f] of Object.entries(forms)) {
    fresh()
    policy(ON)
    seed(v3)
    f()
    const a = await start({ ORCA_DAEMON_JIT_RUNTIME_URL: 'http://127.0.0.1:9/none' })
    const t = await ready()
    ok(
      n + ': Node daemon, terminal answers',
      kind() === 'NODE' && !!(await flow(t)),
      `${kind()} ready ${a.ms}ms | ${logs(a)
        .filter((l) => /fall/.test(l))
        .join(' ')}`
    )
    if (/checked/.test(n)) {
      await stop(a)
      process.kill(pidrec(h).pid, 'SIGTERM')
      await sleep(2500)
      const b = await start()
      await ready()
      ok(n + ': second start does not try it', kind() === 'NODE', `ready ${b.ms}ms`)
      await stop(b)
    } else await stop(a)
  }
}
S.badnet = async () => {
  log('## download failures')
  for (const mode of ['404', 'badsum', 'offline']) {
    fresh()
    policy(ON)
    srv.mode = mode
    srv.hits = []
    const a = await start(
      mode === 'offline' ? { ORCA_DAEMON_JIT_RUNTIME_URL: 'http://127.0.0.1:9/none' } : {}
    )
    const t = await ready()
    const l = await waitFor(() => logs(a).find((x) => /not installed/.test(x)), 90000)
    ok(mode + ': stays on Node', kind() === 'NODE' && !has(v3) && !!(await flow(t)), l)
    const d = `${C}/runtime/bun-aot/${v3}`
    ok(mode + ': nothing left', !fs.existsSync(d) || !/daemon/.test(fs.readdirSync(d).join()))
    await stop(a)
  }
  srv.mode = 'ok'
}
S.off = async () => {
  log('## not selected: no request, no file')
  srv.hits = []
  fresh()
  policy({})
  const a = await start()
  const t = await ready()
  await sleep(70000)
  ok('no request and no file', srv.hits.length === 0 && !has(v3) && kind() === 'NODE')
  await stop(a)
}
S.update = async (from = '321') => {
  log('## update from', from, 'with terminals open')
  use(from)
  fresh()
  policy(ON)
  srv.ver = v3
  let a = await start()
  let t = await ready()
  const m = await mark(t)
  log('old', pidrec(h).appVersion, kind(), 'pid', pidrec(h).pid, 'host', hostpid(h))
  await stop(a)
  use('323')
  a = await start()
  t = await ready()
  await sleep(4000)
  t = await ready()
  ok(
    'shell survives the update',
    (await flow(t)) === m,
    `${m} daemon ${pidrec(h).appVersion} ${kind()} host ${hostpid(h)}`
  )
  log(logs(a).join('\n'))
  ok('downloads', await inst())
  await stop(a)
  a = await start()
  t = await ready()
  ok('reopen keeps the shell', (await flow(t)) === m, kind() + ' ' + pidrec(h).appVersion)
  S.m = m
  S.a = a
  S.t = t
}
S.update324 = async () => {
  log('## next update, file fetched in advance, terminals open')
  srv.ver = v4
  seed(v4)
  const m = S.m
  await stop(S.a)
  use('324')
  const a = await start()
  await sleep(4000)
  const t = await ready()
  ok(
    'moved to the JIT daemon with the shell alive',
    kind() === 'JIT' && (await flow(t)) === m,
    `${kind()} ${pidrec(h).appVersion}`
  )
  log(logs(a).join('\n'))
  ok('old version cleaned', await waitFor(() => !has(v3), 75000))
  S.a = a
  S.t = t
}
S.jitupdate = async () => {
  log('## JIT 323 to JIT 324 with terminals open')
  use('323')
  fresh()
  policy(ON)
  seed(v3)
  let a = await start()
  let t = await ready()
  const m = await mark(t)
  ok('on JIT 323', kind() === 'JIT' && pidrec(h).appVersion === v3)
  await stop(a)
  seed(v4)
  use('324')
  a = await start()
  await sleep(4000)
  t = await ready()
  ok(
    'JIT 324, same shell',
    kind() === 'JIT' && pidrec(h).appVersion === v4 && (await flow(t)) === m,
    pidrec(h).appVersion
  )
  S.a = a
  S.m = m
  S.t = t
}
S.down = async () => {
  log('## downgrade to 1.4.321 with a JIT daemon and a terminal')
  const m = S.m,
    p = pidrec(h).pid
  await stop(S.a)
  use('321')
  let a = await start()
  await sleep(4000)
  let t = await ready()
  ok(
    'shell survives the downgrade',
    (await flow(t)) === m,
    `${kind()} ${pidrec(h).appVersion} same daemon ${pidrec(h).pid === p}`
  )
  log(logs(a).join('\n'))
  await stop(a)
  a = await start()
  await ready()
  await sleep(20000)
  log(
    'files left:',
    execFileSync('sh', ['-c', `ls ${C}/runtime/bun-aot/* 2>&1||true`])
      .toString()
      .trim()
  )
  await stop(a)
}
S.twoapps = async () => {
  log('## app force-quit during the download')
  fresh()
  policy(ON)
  let a = await start()
  await ready()
  await waitFor(
    () =>
      srv.hits.length &&
      fs.existsSync(`${C}/runtime/bun-aot/${v3}`) &&
      fs.readdirSync(`${C}/runtime/bun-aot/${v3}`).length,
    90000
  )
  await quit(a, 'SIGKILL')
  log('left', fs.readdirSync(`${C}/runtime/bun-aot/${v3}`).join())
  a = await start()
  const t = await ready()
  ok('works after it', !!(await flow(t)), kind())
  ok('installs', await inst())
  await sleep(1000)
  log('now', fs.readdirSync(`${C}/runtime/bun-aot/${v3}`).join())
  await stop(a)
}

S.damaged = async () => {
  log('## damaged file is replaced in the background')
  srv.mode = 'ok'
  srv.ver = v3
  srv.hits = []
  fresh()
  policy(ON)
  seed(v3)
  fs.truncateSync(jit(v3), 4e6)
  const a = await start()
  const t = await ready()
  ok('Node meanwhile', kind() === 'NODE')
  ok(
    'good file back',
    await waitFor(() => has(v3) && fs.statSync(jit(v3)).size > 6e7, 90000),
    srv.hits.join()
  )
  await stop(a)
}
S.badserve = async () => {
  log('## served file hangs, or is another version')
  for (const n of ['hang', 'oldver']) {
    fresh()
    policy(ON)
    srv.mode = n
    srv.hits = []
    const a = await start()
    const t = await ready()
    const l = await waitFor(() => logs(a).find((x) => /not installed/.test(x)), 120000)
    ok(
      n + ': never installed, terminal on Node',
      !has(v3) && kind() === 'NODE' && !!(await flow(t)),
      l
    )
    log(
      'failure marker',
      fs.existsSync(C + '/runtime/bun-aot-failures')
        ? fs.readdirSync(C + '/runtime/bun-aot-failures').join()
        : 'none'
    )
    await stop(a)
  }
  srv.mode = 'ok'
}
S.proxy = async () => {
  srv.mode = 'ok'
  const u = 'http://downloads.invalid/f.zst',
    px = `http://127.0.0.1:${srv.port}`
  for (const how of ['Orca setting', 'HTTP_PROXY variable']) {
    log('## through a proxy:', how)
    fresh()
    policy(ON)
    srv.hits = []
    const a = await start({
      ORCA_DAEMON_JIT_RUNTIME_URL: u,
      ...(how[0] === 'H' ? { HTTP_PROXY: px, HTTPS_PROXY: px } : {})
    })
    if (how[0] === 'O') await setting({ httpProxyUrl: px })
    await ready()
    ok(how + ': installs', await inst(), [...new Set(srv.hits)].filter((x) => /zst/.test(x)).join())
    log(logs(a).join('\n'))
    await stop(a)
  }
}
S.clean323 = async () => {
  log('## old version file goes after the update')
  use('323')
  fresh()
  policy(ON)
  seed(v3)
  let a = await start()
  let t = await ready()
  const m = await mark(t)
  await stop(a)
  seed(v4)
  use('324')
  a = await start()
  await sleep(4000)
  t = await ready()
  ok('JIT 324, same shell', kind() === 'JIT' && (await flow(t)) === m)
  ok('323 file gone in the same session', await waitFor(() => !has(v3), 75000))
  ok('324 file kept', has(v4))
  await stop(a)
  use('323')
}
S.lowdisk = async () => {
  log('## 300 MB free disk')
  fresh()
  policy(ON)
  srv.mode = 'ok'
  srv.hits = []
  const d = C + '/runtime/bun-aot'
  fs.mkdirSync(d, { recursive: true })
  const w = W + '/tmp/lowdisk.sh'
  fs.writeFileSync(
    w,
    `#!/bin/sh\nexport REAL="${APP}/orca-ide" D="${d}"\nexec unshare -Urm sh -c 'mount -t tmpfs -o size=300m t "$D" && exec "$REAL" "$@"' orca "$@"\n`,
    { mode: 0o755 }
  )
  const a = await st(h, w, null, {
    extra: { ORCA_DAEMON_JIT_RUNTIME_URL: `http://127.0.0.1:${srv.port}/f.zst` }
  })
  const t = await ready()
  const l = await waitFor(() => logs(a).find((x) => /not installed/.test(x)), 90000)
  ok(
    'low disk: not installed, Node, terminal answers',
    !!l && kind() === 'NODE' && !!(await flow(t)),
    `${l} | big file asked: ${srv.hits.some((x) => x.endsWith('.zst'))}`
  )
  await stop(a)
}
S.serve = async () => {
  for (const withFile of [false, true]) {
    log('## orca serve, opted in, file on disk:', withFile)
    srv.mode = 'ok'
    srv.hits = []
    fresh()
    policy(ON)
    if (withFile) seed(v3)
    const a = await st(h, APP + '/orca-ide', null, {
      args: ['--serve'],
      timeout: 30000,
      extra: { ORCA_DAEMON_JIT_RUNTIME_URL: `http://127.0.0.1:${srv.port}/f.zst` }
    })
    await sleep(3000)
    const c = cj(h, 'terminal', 'create', '--worktree', 'active')
    await sleep(2000)
    log('daemon', kind(), JSON.stringify(c).slice(0, 120))
    await sleep(70000)
    ok(
      'no request, daemon not JIT',
      srv.hits.length === 0 && kind() !== 'JIT' && kind() !== 'none',
      kind()
    )
    log(
      fs
        .readFileSync(a.log, 'utf8')
        .split('\n')
        .filter((l) => /serv|daemon/i.test(l))
        .slice(0, 3)
        .join(' | ')
        .slice(0, 300)
    )
    await stop(a)
  }
}
S.retry = async () => {
  log('## file published late: 404 first, retried by the running app')
  srv.mode = '404'
  srv.ver = v3
  srv.hits = []
  fresh()
  policy(ON)
  const a = await start()
  const t = await ready()
  const f = await waitFor(() => logs(a).find((x) => /not installed: http_404/.test(x)), 120000)
  ok('first try is a 404, Node', !!f && kind() === 'NODE', f)
  const t0 = Date.now()
  srv.mode = 'ok'
  ok(
    'installed without a restart',
    await inst(v3, 15 * 60000),
    `${((Date.now() - t0) / 1000).toFixed(0)} s later`
  )
  ok('terminal still answers', !!(await flow(t)))
  await stop(a)
  process.kill(pidrec(h).pid, 'SIGTERM')
  await sleep(2500)
  const b = await start()
  await ready()
  ok('next daemon is JIT', kind() === 'JIT')
  await stop(b)
}
S.offered = async () => {
  const nv = process.env.LATEST
  log('## offered update', nv, 'published late, app is 1.4.320')
  use('320')
  fresh()
  policy(ON)
  srv.mode = '404'
  srv.hits = []
  const p = Buffer.from(
    `#!/bin/sh\n[ "$1" = --identity ] && echo "${nv} linux-${process.arch}"\nexit 0\n`
  )
  const a = await start()
  await ready()
  await evalApp('window.api.updater.check()')
  const f = await waitFor(
    () => logs(a).find((x) => x.includes(`${nv} not installed: http_404`)),
    120000
  )
  ok('offered version gets a 404', !!f, f)
  const t0 = Date.now()
  srv.body = p
  srv.mode = 'body'
  ok(
    'offered version installed without a restart',
    await inst(nv, 15 * 60000),
    `${((Date.now() - t0) / 1000).toFixed(0)} s later`
  )
  log(logs(a).join('\n'))
  await stop(a)
  use('323')
}
S.frommain = async () => {
  await S.update('main')
}
export { h, C, APP, log, S, clean, quit, pidrec, hostpid, alive, exe, sleep, waitFor, cj, fs, W }
if (process.argv[1].endsWith('/jd.mjs')) {
  for (const n of process.argv.slice(2)) {
    if (/^\d/.test(n)) use(n)
    else await S[n]()
  }
  clean(h)
  process.exit(bad ? 1 : 0)
}
