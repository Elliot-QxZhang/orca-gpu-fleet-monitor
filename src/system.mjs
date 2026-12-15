// Sample Linux counters over a short interval so even the first card has a current CPU reading.
export const systemQuery = `export LC_ALL=C
head -n 1 /proc/stat && sleep 0.25 && head -n 1 /proc/stat &&
awk '/^cpu[0-9]+ / { cores++ } END { print "cores", cores }' /proc/stat &&
awk '/^(MemTotal|MemAvailable|MemFree|Buffers|Cached|SReclaimable|Shmem):/ { print $1, $2 }' /proc/meminfo`

export function parseSystem(text) {
  const [first, last, ...lines] = text.trim().split(/\r?\n/)
  function ticks(line) {
    const [label, ...fields] = (line || '').trim().split(/\s+/)
    if (label !== 'cpu' || fields.length < 4) throw Error('无法读取 /proc/stat。')
    const times = fields.slice(0, 8).map(Number) // guest time is already included in user/nice
    if (!times.every(Number.isFinite)) throw Error('CPU 计数器无效。')
    return { total: times.reduce((a, b) => a + b, 0), idle: times[3] + (times[4] || 0) }
  }
  const a = ticks(first), b = ticks(last)
  const total = b.total - a.total
  const cpu = total > 0 ? Math.max(0, Math.min(100, 100 * (1 - (b.idle - a.idle) / total))) : null
  const fields = Object.fromEntries(lines.map(line => line.replace(':', '').trim().split(/\s+/)))
  const totalKiB = Number(fields.MemTotal)
  if (!(totalKiB > 0)) throw Error('无法读取 /proc/meminfo。')
  const available = fields.MemAvailable !== undefined ? Number(fields.MemAvailable) :
    Number(fields.MemFree) + Number(fields.Buffers) + Number(fields.Cached) + Number(fields.SReclaimable || 0) - Number(fields.Shmem || 0)
  if (!Number.isFinite(available)) throw Error('可用内存读数无效。')
  const usedKiB = totalKiB - Math.max(0, Math.min(totalKiB, available))
  return { cpu, cores: Number(fields.cores), usedKiB, totalKiB, memory: 100 * usedKiB / totalKiB }
}
