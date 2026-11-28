/** Continuous visibility, not fetched-card counts. Monotonic clock input. */
export class ExposureVisibilityGate {
  private since: number | null = null
  private emitted = false
  reset(): void { this.since = null; this.emitted = false }
  sample(ratio: number, documentVisible: boolean, nowMs: number): boolean {
    if (!Number.isFinite(nowMs) || !Number.isFinite(ratio) || !documentVisible || ratio < 0.5 || ratio > 1) {
      this.since = null
      return false
    }
    if (this.emitted) return false
    if (this.since === null || nowMs < this.since) this.since = nowMs
    if (nowMs - this.since < 1000) return false
    this.emitted = true
    return true
  }
  remaining(nowMs: number): number | null {
    return this.since === null || this.emitted ? null : Math.max(0, 1000 - (nowMs - this.since))
  }
}
