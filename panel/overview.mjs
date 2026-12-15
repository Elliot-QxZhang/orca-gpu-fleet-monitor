import { element } from './card.mjs'
import { trend } from './trend.mjs'

function metric(label, tone) {
  const node = element('span', 'host-metric')
  const value = element('strong', 'metric-value', '—')
  const sub = element('span', 'metric-sub')
  const chart = trend(label, tone)
  node.append(element('span', 'metric-label', label), value, sub, chart.canvas)
  return { node, update(percent, caption) {
    value.textContent = Number.isFinite(percent) ? Math.round(percent) + '%' : '—'
    sub.textContent = caption || '—'
    chart.add(percent)
  } }
}

export function createHost(host, select) {
  const node = element('button', 'host-card')
  node.type = 'button'
  node.setAttribute('aria-label', host + '，查看 GPU')
  const head = element('span', 'host-line')
  const status = element('span', 'status', '连接中')
  head.append(element('strong', 'alias', host), status, element('span', 'chevron', '›'))
  const metrics = element('span', 'host-metrics')
  const cpu = metric('CPU', 'compute'), ram = metric('内存', 'capacity')
  metrics.append(cpu.node, ram.node)
  const badges = element('span', 'gpu-badges')
  const note = element('span', 'host-note')
  node.append(head, metrics, badges, note)
  node.onclick = () => select(host)
  function updateBadges(result) {
    const gpus = result.gpus || []
    const labels = []
    const chips = gpus.map(({ index, utilization }) => {
      const chip = element('span', 'gpu-badge', 'GPU' + index)
      const known = Number.isFinite(utilization)
      if (known) chip.style.setProperty('--gpu-hue', String(120 * (1 - utilization / 100)))
      chip.classList.toggle('known', known)
      chip.title = chip.textContent + ' · 计算利用率 ' + (known ? utilization + '%' : '未知')
      labels.push(chip.title)
      return chip
    })
    const state = result.status === 'online' ? '无 NVIDIA GPU' : 'GPU 利用率不可用'
    badges.replaceChildren(...(chips.length ? chips : [element('span', 'metric-sub', state)]))
    node.setAttribute('aria-description', labels.join('，') || state)
  }
  function update(result) {
    node.dataset.status = result.status
    const s = result.system
    status.textContent = { online: '在线', offline: '离线', error: '采集失败', loading: '连接中' }[result.status]
    cpu.update(s?.cpu, s?.cores ? s.cores + ' 逻辑核' : '')
    const gib = kib => (kib / 1048576).toFixed(1)
    ram.update(s?.memory, s ? gib(s.usedKiB) + ' / ' + gib(s.totalKiB) + ' GiB' : '')
    note.textContent = result.message || ''
    note.hidden = !result.message
  }
  update({ status: 'loading' })
  return { node, update, updateBadges }
}
