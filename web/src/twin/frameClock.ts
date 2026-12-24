// The frame clock React Three Fiber runs on, built on THREE.Timer. Fiber 9.8.2 still creates a THREE.Clock, which three.js
// deprecated in r183 and warns about in the console; vite.config.ts swaps that one constructor for this class (ADR-0054).
// It keeps the parts of Clock's interface that fiber uses: getDelta() every frame (the `delta` of every useFrame), start()
// and stop() when the frame loop changes, and the writable elapsedTime and oldTime of the 'never' loop.
// Do not import this in our own code: useFrame already hands out the delta.
import { Timer } from 'three'

export class FrameClock {
  autoStart = true
  running = false
  startTime = 0
  oldTime = 0
  elapsedTime = 0
  private readonly timer = new Timer()

  start(): void {
    this.timer.update() // moves the timer to now, so the time before the start is not counted by the next getDelta()
    this.startTime = performance.now()
    this.oldTime = this.startTime
    this.elapsedTime = 0
    this.running = true
  }

  stop(): void {
    this.getDelta() // as Clock does: count up to the moment of stopping
    this.running = false
    this.autoStart = false
  }

  getElapsedTime(): number {
    this.getDelta()
    return this.elapsedTime
  }

  /** Seconds since the last call. The first call starts the clock and returns 0, as Clock does. */
  getDelta(): number {
    if (this.autoStart && !this.running) {
      this.start()
      return 0
    }
    if (!this.running) return 0
    const delta = this.timer.update().getDelta()
    this.oldTime = performance.now()
    this.elapsedTime += delta
    return delta
  }
}
