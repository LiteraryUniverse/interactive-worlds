import { buildSync } from 'esbuild'
import { expect, test } from '@playwright/test'

// Two independent browser bundles served entirely by Playwright. No live hosts.
function fixture(contents: string) {
  const script = buildSync({
    stdin: { contents, resolveDir: process.cwd() },
    bundle: true,
    write: false,
    minify: true,
  }).outputFiles[0].text
  return `<script>${script}</script>`
}

const host = fixture(`
  import { prepareWorld, startVisit } from './src/host'
  const dock = {place:'dock'}
  const world = prepareWorld('https://atlas.example/project/', [dock, {...dock,entry:'ship'}])
  window.events = []
  window.launch = (approved = true) => {
    const frame = document.createElement('iframe')
    window.visit = startVisit(frame, world, new Set(approved ? ['https://atlas.example'] : []), dock, {
      onSelect: d => events.push(['select',d]),
      onRequestEntry: d => events.push(['entry',d]),
      onUnavailable: () => events.push('unavailable'),
      onClose: () => events.push('closed'),
    })
    document.body.append(frame)
  }
`)
const guest = fixture(`
  import { connectWorld } from './src/creator'
  window.received = []
  window.bridge = connectWorld('https://reader.example', {
    open: d => received.push(d),
    setPaused: paused => received.push(paused)
  })
  addEventListener('message', e => {
    const msg = JSON.parse(e.data)
    if (msg.type === 'hello') window.token = msg.visit
  })
`)

test('an approved public visit crosses origins without leaking reader state', async ({
  page,
}) => {
  const visits: string[] = []
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.hostname === 'reader.example')
      return route.fulfill({ contentType: 'text/html', body: host })
    visits.push(url.pathname + url.search)
    return route.fulfill({ contentType: 'text/html', body: guest })
  })
  await page.goto('https://reader.example/private-reader-state')
  await expect(page.evaluate('launch(false)')).rejects.toThrow(/approved host/)
  expect(visits).toEqual([])
  await page.evaluate('launch()')
  await expect
    .poll(() => page.frames()[1]?.evaluate('window.received'))
    .toEqual([{ place: 'dock' }])
  const frame = page.frames()[1]
  expect(visits).toEqual(['/project/?embed=1'])
  expect(await frame.evaluate('document.referrer')).toBe('')
  expect(await frame.evaluate('location.hash')).toBe('#dock')
  expect(await page.evaluate("visit.open({place:'dock', entry:'crew'})")).toBe(
    false,
  )
  await page.evaluate(
    "visit.setPaused(true); visit.setPaused(false); visit.open({place:'dock',entry:'ship'})",
  )
  await expect
    .poll(() => frame.evaluate('received'))
    .toEqual([{ place: 'dock' }, true, false, { place: 'dock', entry: 'ship' }])

  // Even a valid payload cannot come from a different window or origin.
  const token = await frame.evaluate<string>('token')
  await page.evaluate((visit) => {
    const data = JSON.stringify({ luWorld: 1, type: 'close', visit })
    window.dispatchEvent(
      new MessageEvent('message', {
        source: window,
        origin: 'https://atlas.example',
        data,
      }),
    )
    window.dispatchEvent(
      new MessageEvent('message', {
        source: window.frames[0],
        origin: 'https://other.example',
        data,
      }),
    )
  }, token)
  await frame.evaluate(`
    const send = msg => parent.postMessage(JSON.stringify({luWorld:1,visit:token,type:'close',...msg}), 'https://reader.example')
    parent.postMessage({atlas:1,place:'dock'},'https://reader.example')
    parent.postMessage('{','https://reader.example')
    send({luWorld:2})
    send({visit:crypto.randomUUID()})
    send({extra:'untrusted'})
    send({type:'requestEntry',destination:{place:'dock',url:'https://other.example'}})
    bridge.requestEntry({place:'dock', entry:'crew'})
    bridge.select({place:'dock'})
    bridge.requestEntry({place:'dock',entry:'ship'})
    bridge.close()
  `)
  await expect(page.locator('iframe')).toHaveCount(0)
  expect(await page.evaluate('events')).toEqual([
    ['select', { place: 'dock' }],
    ['entry', { place: 'dock', entry: 'ship' }],
    'closed',
  ])
  expect(await page.evaluate("visit.open({place:'dock'})")).toBe(false)
})

test('a silent viewer falls back and removes its listeners and frame', async ({
  page,
}) => {
  await page.clock.install()
  await page.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: route.request().url().includes('reader.example')
        ? host
        : '<body></body>',
    }),
  )
  await page.goto('https://reader.example/')
  await page.evaluate('launch()')
  await page.clock.fastForward(11000)
  expect(await page.evaluate('events')).toEqual(['unavailable'])
  await expect(page.locator('iframe')).toHaveCount(0)
})

test('a new visit rejects the previous session and ends on navigation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: route.request().url().includes('reader.example') ? host : guest,
    }),
  )
  await page.goto('https://reader.example/')
  await page.evaluate('launch()')
  await expect
    .poll(() => page.frames()[1]?.evaluate('window.received'))
    .toEqual([{ place: 'dock' }])
  const prior = await page.frames()[1].evaluate<string>('token')
  await page.evaluate('visit.dispose(); launch()')
  await expect
    .poll(() => page.frames()[1]?.evaluate('window.received'))
    .toEqual([{ place: 'dock' }])
  const frame = page.frames()[1]
  await frame.evaluate(
    (visit) =>
      parent.postMessage(
        JSON.stringify({ luWorld: 1, visit, type: 'close' }),
        'https://reader.example',
      ),
    prior,
  )
  await frame.evaluate("bridge.select({place:'dock'})")
  await expect
    .poll(() => page.evaluate('events'))
    .toEqual([['select', { place: 'dock' }]])
  await frame.evaluate("location.assign('/other/')")
  await expect(page.locator('iframe')).toHaveCount(0)
  expect(await page.evaluate('events')).toEqual([
    ['select', { place: 'dock' }],
    'unavailable',
  ])
})

test('hash viewer attaches after loading, suppresses echoes and omits hidden entries', async ({
  page,
}) => {
  const atlas = fixture(`
    import {connectAtlas} from './src/creator'
    window.viewer = connectAtlas('https://reader.example')
    window.addEventListener('hashchange', () => viewer.changed(...location.hash.slice(1).split('/')))
  `)
  await page.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: route.request().url().includes('reader.example') ? host : atlas,
    }),
  )
  await page.goto('https://reader.example/')
  await page.evaluate('launch()')
  await expect
    .poll(() => page.evaluate("visit.open({place:'dock',entry:'ship'})"))
    .toBe(true)
  const frame = page.frames()[1]
  await page.evaluate('visit.setPaused(true)')
  await expect.poll(() => frame.evaluate('viewer.paused')).toBe(true)
  await frame.evaluate(
    "viewer.attach(d => d.place === 'dock' && (!d.entry || d.entry === 'ship'))",
  )
  await expect.poll(() => frame.evaluate('location.hash')).toBe('#dock/ship')
  expect(await page.evaluate('events')).toEqual([])
  await frame.evaluate(
    "viewer.changed('dock','private'); viewer.changed('dock'); viewer.changed('dock','ship')",
  )
  await expect
    .poll(() => page.evaluate('events'))
    .toEqual([
      ['select', { place: 'dock' }],
      ['select', { place: 'dock', entry: 'ship' }],
      ['entry', { place: 'dock', entry: 'ship' }],
    ])
})

for (const changes of [[true], [true, false], [false, true]]) {
  test(`playback follows the last pre-load request ${changes.join(',')}`, async ({
    page,
  }) => {
    await page.route('**/*', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: route.request().url().includes('reader.example') ? host : guest,
      }),
    )
    await page.goto('https://reader.example/')
    await page.evaluate(
      `launch(); ${changes.map((paused) => `visit.setPaused(${paused});`).join('')}`,
    )
    const expected = changes.at(-1)
      ? [true, { place: 'dock' }]
      : [{ place: 'dock' }]
    await expect
      .poll(() => page.frames()[1]?.evaluate('window.received'), {
        timeout: 2000,
      })
      .toEqual(expected)
  })
}
