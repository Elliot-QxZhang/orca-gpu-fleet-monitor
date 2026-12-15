// Keep the full per-device driver report as well as the fields used by the compact UI.
export function parseHardware(report) {
  const devices = {}
  const sections = []
  let device
  for (const line of report.split(/\r?\n/)) {
    const header = /^GPU ([\da-f]+:[\da-f]{2}:[\da-f]{2}\.\d)\s*$/i.exec(line)
    if (header) {
      device = { fields: {}, raw: '' }
      devices[header[1].toUpperCase()] = device
      sections.length = 0
      continue
    }
    if (!device) continue
    device.raw += line + '\n'
    const field = /^( +)(\S.*?)\s*$/.exec(line)
    if (!field) continue
    const depth = Math.max(0, Math.floor(field[1].length / 4) - 1)
    sections.length = depth
    const pair = /^(.+?)\s+:\s*(.*)$/.exec(field[2])
    if (!pair) sections[depth] = field[2]
    else device.fields[[...sections, pair[1]].join('/')] = pair[2]
  }
  return devices
}

// NVIDIA pmon puts the column names in a comment; optional engines vary by driver.
export function parsePmon(text) {
  const rates = {}
  let columns = []
  for (const line of text.split('\n')) {
    const words = line.trim().split(/\s+/)
    if (words[0] === '#' && words[1] === 'gpu') columns = words.slice(1)
    if (!/^\d+$/.test(words[0]) || !/^\d+$/.test(words[1]) || !columns.length) continue
    const values = {}
    for (const engine of ['sm', 'mem', 'enc', 'dec']) {
      const value = words[columns.indexOf(engine)]
      values[engine] = /^\d+$/.test(value) ? Number(value) : null
    }
    rates[words[0] + ':' + words[1]] = values
  }
  return rates
}
