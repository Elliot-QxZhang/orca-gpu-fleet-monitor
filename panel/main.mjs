import { defaults, readConfig } from '../src/config.mjs'
import { startPolling } from './poller.mjs'
import { createGpuPage } from './card.mjs'
import { createHost } from './overview.mjs'

const byId = id => document.getElementById(id)
const editor = byId('editor')
const cards = new Map()
let selected = null
let overviewY = 0
let detailRequest
const api = window.orca
let config = defaults
let polling
let badgePolling
let loaded = false
function stopPolling() {
  polling?.stop()
  badgePolling?.stop()
  badgePolling = null
  detailRequest?.abort()
  detailRequest = null
}

function request(method, host, timeout, signal) {
  return api.plugin.request(method, { host, timeout }, { signal, timeoutMs: (timeout + 5) * 1000 })
}

async function readDetail(host, timeout, page) {
  if (detailRequest) return
  const controller = new AbortController()
  detailRequest = controller
  try {
    const data = await request('gpu.detail', host, timeout, controller.signal)
    if (!controller.signal.aborted) page.updateDetail(data)
  } catch {
    if (!controller.signal.aborted) {
      // Some driver versions cannot return an extended report; keep the independent PID query.
      try {
        const processes = await request('gpu.processes', host, timeout, controller.signal)
        if (!controller.signal.aborted) page.updateDetail({ processes })
      } catch {
        if (!controller.signal.aborted) page.updateDetail(null)
      }
    }
  } finally {
    if (detailRequest === controller) detailRequest = null
  }
}

function report(id, message) {
  byId(id).textContent = message
  byId(id).hidden = !message
}

function navigate(host) {
  if (selected === host) return
  if (!selected) overviewY = window.scrollY
  const previous = selected
  selected = host
  renderPage()
  if (host) {
    window.scrollTo(0, 0)
    byId('back').focus({ preventScroll: true })
  } else {
    window.scrollTo(0, overviewY)
    cards.get(previous)?.node.focus({ preventScroll: true })
  }
}

function renderPage() {
  stopPolling()
  const host = selected
  byId('back').hidden = !host
  byId('title').textContent = host ? host + ' · GPU' : '服务器总览'
  byId('empty').hidden = config.servers.length > 0
  byId('refresh').disabled = !config.servers.length
  if (host) {
    const page = createGpuPage(config)
    byId('fleet').replaceChildren(page.node)
    byId('summary').textContent = '正在读取 GPU…'
    polling = startPolling({ ...config, servers: [host] }, (...args) => request('gpu.sample', ...args),
      (_, result) => {
        page.update(result)
        byId('summary').textContent = result.status === 'online' ? result.gpus.length + ' 张 GPU' :
          result.status === 'offline' ? '服务器离线' : 'GPU 采集失败'
        if (result.gpus?.length) void readDetail(host, config.sshTimeout, page)
        else { detailRequest?.abort(); detailRequest = null }
      })
    return
  }
  byId('fleet').replaceChildren(...Array.from(cards.values(), card => card.node))
  function summary() {
    const online = Array.from(cards.values()).filter(card => card.node.dataset.status === 'online').length
    byId('summary').textContent = online + ' / ' + cards.size + ' 台在线'
  }
  summary()
  badgePolling = startPolling(config, (...args) => request('gpu.usage', ...args), (server, result) => {
    cards.get(server).updateBadges(result)
  })
  polling = startPolling(config, (...args) => request('system.sample', ...args), (server, result) => {
    cards.get(server).update(result)
    summary()
  })
}

function apply(next) {
  if (loaded && JSON.stringify(config) === JSON.stringify(next)) return
  loaded = true
  config = next
  if (!next.servers.includes(selected)) selected = null
  const oldCards = new Map(cards)
  cards.clear()
  for (const host of next.servers) cards.set(host, oldCards.get(host) || createHost(host, navigate))
  document.body.classList.toggle('compact', next.compactMode)
  renderPage()
}

function edit(open) {
  editor.hidden = !open
  byId('settings').setAttribute('aria-expanded', String(open))
  report('invalid', '')
  if (!open) {
    byId('settings').focus()
    return
  }
  const fields = editor.elements
  fields.servers.value = config.servers.join('\n')
  fields.refreshInterval.value = config.refreshInterval
  fields.sshTimeout.value = config.sshTimeout
  for (const field of ['showPower', 'showTemperature', 'compactMode']) fields[field].checked = config[field]
  editor.scrollIntoView({ block: 'nearest' })
  fields.servers.focus()
}

editor.onsubmit = async event => {
  event.preventDefault()
  const fields = editor.elements
  const submit = editor.querySelector('[type=submit]')
  submit.disabled = true
  try {
    const next = readConfig({
      servers: fields.servers.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean),
      refreshInterval: fields.refreshInterval.valueAsNumber, sshTimeout: fields.sshTimeout.valueAsNumber,
      showTemperature: fields.showTemperature.checked, showPower: fields.showPower.checked,
      compactMode: fields.compactMode.checked
    })
    await api.storage.set('config', next)
    apply(next)
    report('problem', '')
    edit(false)
  } catch (error) {
    report('invalid', error.message)
  } finally {
    submit.disabled = false
  }
}

let loadNumber = 0
async function load() {
  const number = ++loadNumber
  try {
    const stored = await api.storage.get('config')
    if (number !== loadNumber) return
    apply(readConfig(stored ?? defaults))
    report('problem', '')
  } catch (error) {
    if (number !== loadNumber) return
    report('problem', '读取配置失败。' + error.message)
    if (!loaded) byId('summary').textContent = '配置未载入'
  }
}

byId('back').onclick = () => navigate(null)
window.addEventListener('keydown', event => {
  if (event.key === 'Escape' && editor.hidden && selected) navigate(null)
})
byId('settings').onclick = () => edit(editor.hidden)
byId('cancel').onclick = () => edit(false)
byId('refresh').onclick = () => {
  if (!loaded) return load()
  polling.refresh()
  badgePolling?.refresh()
}
if (api) {
  api.storage.onDidChange(({ key }) => { if (key === 'config') void load() })
  void load()
} else {
  byId('summary').textContent = '请在 Orca 侧边栏中打开插件。'
  byId('settings').disabled = byId('refresh').disabled = true
}
window.addEventListener('pagehide', stopPolling, { once: true })
