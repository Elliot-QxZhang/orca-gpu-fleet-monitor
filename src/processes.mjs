// Keep the NVIDIA snapshot and ps on the same SSH host and in the same round trip.
// Only decimal PIDs from the driver's Process ID field are passed to ps.
import { parseHardware, parsePmon } from './hardware.mjs'

// PID start time distinguishes a recycled PID. utime/stime exclude child processes.
const cpuMarker = '--- GPU FLEET CPU ---'
const cpuQuery = `printf '\\n%s\\n' '${cpuMarker}'
getconf CLK_TCK
cut -d' ' -f1 /proc/uptime
printf '%s\\n' "$pids" | awk -F, '{
  for (i=1; i<=NF; i++) {
    if ($i !~ /^[0-9]+$/) continue
    file="/proc/" $i "/stat"
    if ((getline line < file) > 0) {
      sub(/^.*[)] /, "", line)
      split(line, f, " ")
      print $i, f[20], f[12]+f[13]
    }
    close(file)
  }
}'`

function snapshotQuery(detail) {
  return `export LC_ALL=C
snapshot=$(nvidia-smi -q ${detail ? '' : '-d PIDS'}) || exit 1
printf '%s\\n' "$snapshot"
printf '\\n%s\\n' '--- GPU FLEET OWNERS ---'
pids=$(printf '%s\\n' "$snapshot" | awk '$1=="Process" && $2=="ID" && $3==":" && $4~/^[0-9]+$/ && !seen[$4]++ {print $4}' | paste -sd, -)
if [ -n "$pids" ]; then
  ps -ww -o pid= -o user:64= ${detail ? '-o pcpu= -o rss= -o args=' : ''} -p "$pids" || :
fi
${detail ? cpuQuery : ''}`
}

export const processQuery = snapshotQuery(false)
const pmonMarker = '--- GPU FLEET PMON ---'
const linkMarker = '--- GPU FLEET NVLINK ---'
export const detailQuery = snapshotQuery(true) + `
printf '\\n%s\\n' '${pmonMarker}'
nvidia-smi pmon -s u -c 1 2>/dev/null || :
printf '\\n%s\\n' '${linkMarker}'
links=$(nvidia-smi nvlink -s 2>/dev/null) || :
if printf '%s' "$links" | grep -Eq 'Link [0-9]+: [0-9]'; then
  printf '%s\\n' "$links"
  nvidia-smi nvlink -gt d 2>/dev/null || :
  nvidia-smi nvlink -e 2>/dev/null || :
fi`

export function parseDetail(output) {
  const [systemSnapshot, monitor = ''] = output.split('\n' + pmonMarker + '\n')
  const [snapshot, ticks = ''] = systemSnapshot.split('\n' + cpuMarker + '\n')
  const [hz, uptime, ...times] = ticks.trim().split('\n')
  const cpu = { hz: Number(hz), uptime: Number(uptime) || null, pids: {} }
  for (const line of times) {
    const [pid, start, ticks] = line.trim().split(/\s+/)
    if (/^\d+$/.test(pid)) cpu.pids[pid] = { start, ticks: Number(ticks) }
  }
  const [pmon, links = ''] = monitor.split('\n' + linkMarker + '\n')
  const nvlink = {}
  let index
  for (const line of links.split('\n')) {
    const header = /^GPU (\d+):/.exec(line)
    if (header) index = header[1]
    else if (index !== undefined && line.trim()) nvlink[index] = (nvlink[index] || '') + line.trim() + '\n'
  }
  const report = snapshot.split(ownersMarker)[0]
  return { cpu, hardware: parseHardware(report), processes: parseProcesses(snapshot), rates: parsePmon(pmon), nvlink }
}

const ownersMarker = '\n--- GPU FLEET OWNERS ---\n'

export function parseProcesses(output) {
  const parts = output.replace(/\r\n/g, '\n').split(ownersMarker)
  if (parts.length !== 2) throw Error('进程快照不完整。')
  const owners = new Map()
  for (const line of parts[1].split('\n')) {
    const entry = /^\s*(\d+)\s+(\S+)(?:\s+([\d.]+)\s+(\d+)\s*(.*))?\s*$/.exec(line)
    if (entry) owners.set(entry[1], {
      user: entry[2], ...(entry[3] ? { cpu: Number(entry[3]), rss: Number(entry[4]), command: entry[5] } : {})
    })
  }
  const byBus = {}
  let bus = null
  let process = null
  for (const line of parts[0].split('\n')) {
    const device = /^GPU ([\da-f]+:[\da-f]{2}:[\da-f]{2}\.\d)\s*$/i.exec(line)
    if (device) {
      bus = device[1].toUpperCase()
      byBus[bus] = null // Only an explicit Processes section establishes an empty list.
      process = null
      continue
    }
    if (!bus) continue
    if (/^ {4}\S/.test(line)) process = null
    const field = line.trim()
    if (/^Processes\s*(?::\s*(?:None|Not Found))?$/i.test(field)) {
      byBus[bus] = []
      continue
    }
    const entry = /^([^:]+?)\s*:\s*(.*)$/.exec(field)
    if (!entry) continue
    const [, key, value] = entry
    if (key === 'Process ID' && /^\d+$/.test(value)) {
      process = { pid: Number(value), user: null, ...owners.get(value), type: null, name: null, used: null }
      byBus[bus] ??= []
      byBus[bus].push(process)
    } else if (process) {
      if (key === 'Type') process.type = value
      if (key === 'Name') process.name = value
      if (key === 'Used GPU Memory' && /^\d+ MiB$/.test(value)) process.used = parseInt(value, 10)
    }
  }
  if (!Object.keys(byBus).length) throw Error('无法读取 GPU 进程列表。')
  for (const rows of Object.values(byBus)) {
    rows?.sort((a, b) => (b.used ?? -1) - (a.used ?? -1) || a.pid - b.pid)
  }
  return byBus
}
