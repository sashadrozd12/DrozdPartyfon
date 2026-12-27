// node tests/session.mjs — real Chrome restarts, no Supabase account or .env needed.
import assert from 'node:assert/strict'
import { mkdtempDisposable } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const storageKey = 'drozdpartyfon-auth'
const api = 'https://session-test.invalid'
const key = 'sb_publishable_session_test'
const user = { id: crypto.randomUUID(), email: 'session-test@amestat.invalid', role: 'authenticated' }
const password = crypto.randomUUID()
const requests = { password: 0, refresh: 0, owner: 0, jobs: 0, logout: 0 }
const unauthorized = []
let token
let now = Date.now()
let failOwnerOnce = false
const guest={id:crypto.randomUUID(),email:'guest@test.invalid',name:'Тест',created_at:new Date().toISOString(),blocked:false}
const invitation={id:crypto.randomUUID(),token:crypto.randomUUID(),created_at:guest.created_at,revoked:false,used_by:null}
let guestToken

function issueToken() {
  const expires_at = Math.floor(now / 1000) + 3600
  const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const access_token = [
    { alg: 'HS256', typ: 'JWT' }, { sub: user.id, exp: expires_at }, crypto.randomUUID(),
  ].map(encode).join('.')
  token = { user, access_token, refresh_token: crypto.randomUUID(), token_type: 'bearer', expires_at, expires_in: 3600 }
  return token
}

async function intercept(route, origin) {
  const req = route.request()
  const u = new URL(req.url())
  if (u.origin === origin) return route.continue()
  const headers = {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': req.headers()['access-control-request-headers'] ?? '*',
  }
  const reject = () => {
    unauthorized.push(req.method() + ' ' + u.origin + u.pathname)
    return route.abort('blockedbyclient')
  }
  if (u.origin !== api) return reject()
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
  if (req.headers().apikey !== key) return reject()
  const ok = json => route.fulfill({ headers, json })
  if(u.pathname==='/rest/v1/rpc/partyfon_guest'){
    const {op,args}=req.postDataJSON()
    if(op==='register'&&args.email===guest.email&&args.invite===invitation.token&&args.password===password){
      guestToken=crypto.randomUUID()
      return ok({id:guest.id,token:guestToken})
    }
    if(args.token!==guestToken||!guestToken)return ok('denied')
    if(op==='load')return ok({id:guest.id,jobs:[]})
    if(op==='check')return ok(guest.id)
    if(op==='logout')return ok(true)
    return reject()
  }
  if (req.method() === 'POST' && u.pathname === '/auth/v1/token') {
    const body = req.postDataJSON()
    const grant = u.searchParams.get('grant_type')
    if (grant === 'password' && body.email === user.email && body.password === password) {
      requests.password++
    } else if (grant === 'refresh_token' && token && body.refresh_token === token.refresh_token) {
      requests.refresh++
    } else return reject()
    return ok(issueToken())
  }
  if (!token || token.expires_at * 1000 <= now ||
      req.headers().authorization !== 'Bearer ' + token.access_token) return reject()
  if(u.pathname==='/rest/v1/rpc/partyfon_admin'){
    const {op,args}=req.postDataJSON()
    if(op==='block')guest.blocked=args.blocked
    if(op==='edit')guest.name=args.name
    if(op==='revoke')invitation.revoked=true
    return ok({members:[guest],invites:op==='list'?[]:[invitation]})
  }
  if (u.pathname === '/rest/v1/rpc/partyfon_is_owner' && req.method() === 'POST') {
    requests.owner++
    if (failOwnerOnce) {
      failOwnerOnce = false
      return route.fulfill({ status: 503, headers, json: { message: 'Temporary outage' } })
    }
    return ok(true)
  }
  if (u.pathname === '/rest/v1/partyfon_jobs' && req.method() === 'GET') {
    requests.jobs++
    return ok([])
  }
  if (u.pathname === '/auth/v1/logout' && req.method() === 'POST' && u.searchParams.get('scope') === 'local') {
    requests.logout++
    token = undefined
    return route.fulfill({ status: 204, headers })
  }
  return reject()
}

// Keep Vite's generated cache and this test's entire Chrome profile in a disposable directory.
const temp = await mkdtempDisposable(join(tmpdir(), 'partyfon-session-'))
process.env.VITE_SUPABASE_URL = api
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = key
let server
try {
  server = await createServer({
    root: join(import.meta.dirname, '..'), configFile: false, envFile: false, envDir: false,
    cacheDir: join(temp.path, 'vite'), logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, ws: false, watch: null },
  })
  await server.listen()
  const url = server.resolvedUrls.local[0]
  const origin = new URL(url).origin

  async function launch(check, indexedOnly = false) {
    const profile = join(temp.path, indexedOnly ? 'indexed-only' : 'regular')
    const context = await chromium.launchPersistentContext(profile, {
      channel: 'chrome', headless: true, serviceWorkers: 'block',
      args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
    })
    try {
      await context.route('**/*', route => intercept(route, origin))
      await context.routeWebSocket('**/*', socket => socket.close())
      if (indexedOnly) await context.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', {
          get() { throw new DOMException('Storage disabled for test', 'SecurityError') },
        })
      })
      const page = await context.newPage()
      page.setDefaultTimeout(12_000)
      await page.clock.setFixedTime(new Date(now))
      await page.goto(url)
      const button = name => page.getByRole('button', { name, exact: true })
      const session = () => page.evaluate(k => JSON.parse(localStorage.getItem(k)), storageKey)
      await check({ page, button, session })
      const state = await context.storageState({ indexedDB: true })
      const tab = await page.evaluate(() => JSON.stringify(sessionStorage))
      if (indexedOnly) {
        const databases = state.origins.find(o => o.origin === origin)?.indexedDB ?? []
        const records = databases.flatMap(db => db.stores.flatMap(store => store.records))
        assert.equal(records.some(item => item.key === storageKey), Boolean(token))
      }
      assert.ok(!JSON.stringify(state).includes(password) && !tab.includes(password),
        'The application must not store the password in browser storage')
      assert.deepEqual(unauthorized, [])
    } finally {
      // Closing a persistent context closes its Chrome process. No storageState is injected on restart.
      await context.close()
    }
  }

  async function signIn({ page, button }) {
    await page.getByLabel('Логин').fill('session-test')
    await page.getByLabel('Пароль').fill(password)
    await button('Войти').click()
    await button('Календарь').waitFor()
  }
  async function signOut(button) {
    await button('Меню').click()
    await button('Выйти').click()
    await button('Войти').waitFor()
  }
  await launch(async ({ page, button, session }) => {
    await signIn({ page, button })
    assert.equal((await session()).refresh_token, token.refresh_token)
    await button('Меню').click()
    await button('Настройки').click()
    await button('Повернуть на 90°').click()
    await button('Повернуть на 90°').click()
    assert.equal(await page.locator('html').getAttribute('data-angle'),'180')
  })
  const initial = token
  await launch(async ({ page, button, session }) => {
    await button('Календарь').waitFor()
    assert.equal(await page.locator('html').getAttribute('data-angle'),'180')
    assert.equal((await session()).access_token, initial.access_token)
    assert.equal(requests.refresh, 0)
    assert.equal(requests.jobs, 2)
  })
  failOwnerOnce = true
  await launch(async ({ page, button, session }) => {
    await button('Повторить').waitFor()
    assert.equal(await page.locator('input[type=password]').count(), 0)
    assert.equal((await session()).refresh_token, initial.refresh_token)
    await button('Повторить').click()
    await button('Календарь').waitFor()
    assert.equal(requests.password, 1)
  })
  now = initial.expires_at * 1000 + 60_000
  await launch(async ({ button, session }) => {
    await button('Календарь').waitFor()
    assert.equal(requests.refresh, 1)
    assert.notEqual(token.refresh_token, initial.refresh_token)
    assert.equal((await session()).refresh_token, token.refresh_token)
    assert.equal((await session()).access_token, token.access_token)
    await signOut(button)
    assert.equal(await session(), null)
  })
  await launch(async ({ page, button, session }) => {
    await button('Войти').waitFor()
    assert.equal(await page.locator('html').getAttribute('data-angle'),'180')
    assert.equal(await page.getByLabel('Пароль').inputValue(), '')
    assert.equal(await session(), null)
  })
  assert.deepEqual(requests, { password: 1, refresh: 1, owner: 5, jobs: 4, logout: 1 })
  console.log('Passed Chrome restart, 503 retry, token refresh, explicit logout, password storage checks')

  await launch(async ctx=>{
    await signIn(ctx)
    assert.equal(await ctx.page.locator('html').getAttribute('data-angle'),'0')
  }, true)
  await launch(async ({ button }) => {
    await button('Календарь').waitFor()
    await signOut(button)
  }, true)
  await launch(async ({ button }) => button('Войти').waitFor(), true)
  assert.deepEqual(requests, { password: 2, refresh: 1, owner: 7, jobs: 6, logout: 2 })
  console.log('Passed IndexedDB-only restart and logout')
  await launch(async ctx=>{
    const {page,button}=ctx
    await signIn(ctx)
    await button('Меню').click()
    await button('Настройки').click()
    await button('Администрирование').click()
    await button('Изменить · '+guest.email).click()
    await page.getByLabel('Имя',{exact:true}).fill('Профиль')
    await button('Сохранить').click()
    await page.getByText('Профиль',{exact:true}).waitFor()
    await button('Заблокировать · '+guest.email).click()
    await button('Разблокировать · '+guest.email).click()
    await button('Создать ссылку').click()
    await button('Копировать').click()
    assert.ok((await page.locator('.admin-link input').inputValue()).endsWith('#invite='+invitation.token))
    await button('Отозвать').click()
    await page.getByText('Отозвано').waitFor()
    await button('Закрыть').click()
    await button('Администрирование').waitFor()
    await button('Закрыть').click()
    await signOut(button)
  })
  invitation.token=crypto.randomUUID()
  invitation.revoked=false
  await launch(async({page,button})=>{
    await page.goto(url+'?test=registration#invite='+invitation.token)
    await page.getByLabel('Имя',{exact:true}).fill(guest.name)
    await page.getByLabel('Электронная почта',{exact:true}).fill(guest.email)
    await page.getByLabel('Пароль',{exact:true}).fill(password)
    await button('Зарегистрироваться').click()
    await button('Календарь').waitFor()
    assert.equal(new URL(page.url()).hash,'')
    assert.equal(await page.locator('html').getAttribute('data-angle'),'0')
    await button('Меню').click()
    await button('Настройки').click()
    await button('Повернуть на 90°').click()
    assert.equal(await button('Администрирование').count(),0)
  })
  await launch(async({page,button})=>{
    await button('Календарь').waitFor()
    assert.equal(await page.locator('html').getAttribute('data-angle'),'90')
    guestToken=undefined
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
    await button('Войти').waitFor()
    assert.equal(await page.locator('html').getAttribute('data-angle'),'180')
  })
  console.log('Passed administration, invitation, guest isolation, rotation, session revocation')
} finally {
  try { await server?.close() } finally { await temp.remove() }
}
