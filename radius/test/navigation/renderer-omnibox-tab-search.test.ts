import assert from 'node:assert/strict'
import test from 'node:test'
import { createTabSearchSubactions, combineOmniboxSubactions, tabSearchAction } from '../../src/renderer/features/navigation/services/renderer-omnibox-tab-search'
import type { NativeBrowserShellTabsSourceSnapshot } from '../../src/renderer/features/native-shell/native-browser-shell-tabs-source'
import type { TabSearchRecentlyClosedEntry } from '../../src/shared/tab-search/contracts'
import type { OmnibarOverlaySuggestion } from '../../src/shared/omnibar-overlay/contracts'

function harness() {
  const calls: unknown[] = []
  let profile = 'profile-a'
  let reads = 0
  const state = { activeTabId: 1,
    tabs: Array.from({ length: 9 }, (_, i) => ({ tabId: i + 1, title: `Open ${i + 1}`, url: `https://open-${i + 1}.test`, favicons: [] })),
    setActiveTab: async (...args: unknown[]) => { calls.push(['select', ...args]) },
    addTab: async (url?: string) => { calls.push(['add', url]); return 42 },
    restoreRecentlyClosedEntry: async (entry: unknown) => { calls.push(['restore', entry]) },
  } as unknown as NativeBrowserShellTabsSourceSnapshot
  const closed: TabSearchRecentlyClosedEntry[] = Array.from({ length: 14 }, (_, i) => ({
    id: `closed-${i}`, type: i === 12 ? 'tabGroup' : i === 13 ? 'window' : 'tab',
    title: `Closed ${i}`, url: `https://closed-${i}.test`, tabCount: i >= 12 ? 3 : 1,
  }))
  const provider = createTabSearchSubactions('prompt', { readTabs: () => state,
    profileKey: () => profile, loadRecentlyClosed: async () => { reads++; return closed } })
  const read = (query = '', path = ['tabs'], revision = 2) => provider.read({ path, query, revision })
  return { provider, read, calls, state, closed, changeProfile: () => { profile = 'profile-b' }, reads: () => reads }
}

test('Search Tabs is a child action; root retains the exact groups, overflow and footer options', async () => {
  assert.equal(tabSearchAction('prompt').subaction?.id, 'tabs')
  const h = harness(), rows = await h.read()
  assert.deepEqual(rows.map(row => row.title), ['Open 1', 'Open 2', 'Open 3', 'Open 4', 'Open 5', 'Show All',
    'Closed 0', 'Closed 1', 'Closed 2', 'Closed 3', 'Closed 4', 'Closed 5', 'Show More', 'History', 'Bookmarks'])
  assert.deepEqual(rows.filter(row => row.sectionTitle !== undefined).map(row => row.sectionTitle), ['Open Tabs', 'Recently Closed', ''])
  assert.deepEqual(rows.filter(row => row.subaction).map(row => row.subaction?.id), ['open', 'recent'])
})

test('a closed window or group with one tab says "(1 tab)"', async () => {
  const h = harness()
  h.closed[12].tabCount = 1
  h.closed[13].tabCount = 2
  assert.equal((await h.read('closed-12.test'))[0].title, 'Closed 12 (1 tab)')
  assert.equal((await h.read('closed-13.test'))[0].title, 'Closed 13 (2 tabs)')
})

test('filtering finds titles and URLs beyond overflow; expanded lists expose every entry', async () => {
  const h = harness()
  assert.equal((await h.read('OPEN-9.test'))[0].title, 'Open 9')
  assert.equal((await h.read('closed-13.test'))[0].title, 'Closed 13 (3 tabs)')
  assert.equal((await h.read('', ['tabs', 'open'])).length, 9)
  assert.equal((await h.read('', ['tabs', 'recent'])).length, 14)
  assert.equal(h.reads(), 1, 'cache the original recent list for this prompt')
  const empty = await h.read('not present')
  assert.deepEqual(empty.map(row => row.title), ['No matching tabs', 'History', 'Bookmarks'])
  assert.equal(empty[0].allowedToBeDefaultMatch, false)
})

test('open, restore tab/group/window, History and Bookmarks reuse existing native action owners', async () => {
  const h = harness()
  const open = (await h.read())[0]
  await h.provider.perform(open)
  assert.deepEqual(h.calls[0], ['select', 1, { focus: 'page', forceFocus: true }])
  for (const index of [0, 12, 13]) {
    const rows = await h.read('', ['tabs', 'recent'])
    await h.provider.perform(rows[index])
    assert.deepEqual(h.calls.at(-1), ['restore', { id: `closed-${index}`, type: h.closed[index].type }])
  }
  for (const title of ['History', 'Bookmarks']) {
    const rows = await h.read()
    await h.provider.perform(rows.find(row => row.title === title)!)
    assert.deepEqual(h.calls.at(-1), ['add', `chrome://${title.toLowerCase()}`])
  }
})

test('stale results, removed tabs, changed profiles and nested rows cannot execute', async () => {
  const h = harness(), rows = await h.read()
  await assert.rejects(h.provider.perform(rows.find(row => row.subaction)!), /no longer available/)
  await h.read('Open 2', ['tabs'], 3)
  await assert.rejects(h.provider.perform(rows[0]), /no longer available/)
  const fresh = (await h.read())[0]
  h.state.tabs.splice(0, 1)
  await assert.rejects(h.provider.perform(fresh), /no longer open/)
  h.changeProfile()
  await assert.rejects(h.read(), /profile changed/)
  assert.deepEqual(h.calls, [])
})

test('Files and Search Tabs fence ownership when switching providers during an async read', async () => {
  let resolve!: (rows: OmnibarOverlaySuggestion[]) => void
  const calls: string[] = []
  const delayed = { read: () => new Promise<OmnibarOverlaySuggestion[]>(r => { resolve = r }), perform: async () => { calls.push('file') } }
  const tab = { id: 'tab', title: 'Tab', url: '', actionId: 'tabs.search.select', type: 'radius-command' }
  const provider = combineOmniboxSubactions(delayed, { read: async () => [tab], perform: async () => { calls.push('tab') } })
  const pending = provider.read({ path: ['files'], query: '', revision: 1 })
  await provider.read({ path: ['tabs'], query: '', revision: 2 })
  resolve([{ ...tab, id: 'file' }])
  assert.deepEqual(await pending, [])
  await assert.rejects(provider.perform({ ...tab, id: 'file' }), /no longer available/)
  await provider.perform(tab)
  await assert.rejects(provider.perform(tab), /no longer available/)
  assert.deepEqual(calls, ['tab'])
})

test('local tabs never wait for history or favicons; late metadata updates only the latest query', async () => {
  const h = harness()
  let history!: (entries: TabSearchRecentlyClosedEntry[]) => void, icons!: () => void
  const updates: OmnibarOverlaySuggestion[][] = []
  const provider = createTabSearchSubactions('progressive', { readTabs: () => h.state, profileKey: () => 'a',
    loadRecentlyClosed: () => new Promise(resolve => { history = resolve }),
    prepareFavicons: () => new Promise(resolve => { icons = resolve }) })
  const first = await provider.read({ path: ['tabs'], query: '', revision: 1 }, rows => updates.push(rows))
  assert.equal(first[0].title, 'Open 1')
  const next = await provider.read({ path: ['tabs'], query: 'Closed 13', revision: 2 }, rows => updates.push(rows))
  assert.equal(next[0].title, 'No matching tabs')
  history(h.closed)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(updates.at(-1)?.map(row => row.title), ['Closed 13 (3 tabs)', 'History', 'Bookmarks'])
  assert(updates.every(rows => rows.every(row => !row.title.startsWith('Open '))))
  icons(); await new Promise(resolve => setImmediate(resolve))
  await provider.perform(updates.at(-1)![0])
  assert.deepEqual(h.calls.at(-1), ['restore', { id: 'closed-13', type: 'window' }])
})

test('metadata failures leave usable tabs; profile changes and provider switches fence refresh ownership', async () => {
  const h = harness()
  let resolve!: (entries: TabSearchRecentlyClosedEntry[]) => void
  let profile = 'a'
  const tabs = createTabSearchSubactions('p', { readTabs: () => h.state, profileKey: () => profile,
    loadRecentlyClosed: () => new Promise(r => { resolve = r }), prepareFavicons: async () => { throw Error('icon failed') } })
  const updates: OmnibarOverlaySuggestion[][] = []
  const combined = combineOmniboxSubactions({ read: async () => [], perform: async () => {} }, tabs)
  assert.equal((await combined.read({ path: ['tabs'], query: '', revision: 1 }, rows => updates.push(rows)))[0].title, 'Open 1')
  await combined.read({ path: ['files'], query: '', revision: 2 }, rows => updates.push(rows))
  profile = 'b'; resolve(h.closed)
  await new Promise(r => setImmediate(r))
  assert.equal(updates.length, 0)
})
