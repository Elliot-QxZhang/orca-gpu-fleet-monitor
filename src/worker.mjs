import { sample, sampleProcesses, sampleSystem, sampleDetail, sampleUsage } from './collector.mjs'

export default function activate(orca) {
  orca.panels.handle('system.sample', ({ host, timeout }, { signal }) => sampleSystem(host, timeout, signal))
  orca.panels.handle('gpu.usage', ({ host, timeout }, { signal }) => sampleUsage(host, timeout, signal))
  orca.panels.handle('gpu.detail', ({ host, timeout }, { signal }) => sampleDetail(host, timeout, signal))
  orca.panels.handle('gpu.processes', ({ host, timeout }, { signal }) => sampleProcesses(host, timeout, signal))
  orca.panels.handle('gpu.sample', ({ host, timeout }, { signal }) => sample(host, timeout, signal))
}
