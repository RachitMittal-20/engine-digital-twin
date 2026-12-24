// r3f-perf's panel (fps, GPU time, draw calls), for development only. TwinCanvas imports this file lazily behind
// import.meta.env.DEV, so neither it nor r3f-perf (a devDependency) reaches a production bundle.
import { Perf } from 'r3f-perf'

export default function PerfOverlay() {
  // Above the status strip, below the component list: the one place no panel uses.
  return <Perf position="bottom-left" showGraph={false} style={{ position: 'absolute', bottom: '5.75rem', left: '1rem' }} />
}
