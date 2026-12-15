import "@testing-library/jest-dom/vitest"
import { cleanup } from "@testing-library/react"
import { afterEach, beforeEach, vi } from "vitest"

// happy-dom has no layout and no ResizeObserver. Give tests inert stand-ins; individual tests replace
// them with recording fakes where the behavior matters.
if (typeof globalThis.ResizeObserver === "undefined") {
  class ResizeObserverShim {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver = ResizeObserverShim as unknown as typeof ResizeObserver
}

// happy-dom 20 runs real Web Animations, and cancel() leaves an animation's finished promise rejected
// with nothing to catch it, which fails a run whose tests all pass. Nothing scrolls without layout either,
// and cmdk scrolls its active item into view. So every test starts with an inert animate() and
// scrollIntoView(), fresh so their call counts start at zero; a test that reads the frames or the scrolls
// spies on them or replaces them in its own beforeEach, which runs after this one.
beforeEach(() => {
  if (typeof HTMLElement === "undefined") return
  Object.defineProperty(HTMLElement.prototype, "animate", {
    configurable: true,
    writable: true,
    value: vi.fn(() => ({ cancel() {}, finish() {}, currentTime: 0, onfinish: null })),
  })
  Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, writable: true, value: vi.fn() })
})

afterEach(() => {
  cleanup()
})
