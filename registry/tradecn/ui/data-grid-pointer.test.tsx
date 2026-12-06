import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { createRef, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createRowStore } from "@/registry/tradecn/lib/row-store"
import { DataGrid, type ColumnDef } from "@/registry/tradecn/ui/data-grid"

interface Quote { id: string; px: number }
const rect = { width: 600, height: 200 }
const columns: ColumnDef<Quote>[] = [{ key: "px", header: "Price", width: 300, accessor: row => row.px }]
const pointer = { pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: 1 }

function setup(ids = ["a", "b", "c"]) {
  const store = createRowStore<Quote>({ getRowId: row => row.id })
  store.applyDeltas({ upsert: ids.map((id, px) => ({ id, px })) })
  return { store, columns, label: "Quotes", initialRect: rect, onSelectionChange: vi.fn(), onFocusedRowChange: vi.fn(), onRowActivate: vi.fn() }
}

function cell(grid: HTMLElement, id: string) {
  return grid.querySelector<HTMLElement>(`[data-row-id="${id}"] [data-col="px"]`)!
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "animate").mockImplementation(() => ({ cancel() {}, currentTime: 0, onfinish: null }) as unknown as Animation)
  for (const [property, size] of [["offsetWidth", rect.width], ["offsetHeight", rect.height]] as const) {
    vi.spyOn(HTMLElement.prototype, property, "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("overflow-auto") ? size : 0
    })
  }
})
afterEach(() => vi.restoreAllMocks())

describe("DataGrid pointer ownership", () => {
  it("keeps plain-row range, toggle, secondary focus and activation behavior", () => {
    const props = setup()
    render(<DataGrid {...props} />)
    const grid = screen.getByRole("grid")
    fireEvent.pointerDown(cell(grid, "a"), pointer)
    expect(props.onSelectionChange).toHaveBeenLastCalledWith(new Set(["a"]))
    fireEvent.pointerDown(cell(grid, "c"), { ...pointer, shiftKey: true })
    expect(props.onSelectionChange).toHaveBeenLastCalledWith(new Set(["a", "b", "c"]))
    fireEvent.pointerDown(cell(grid, "b"), { ...pointer, ctrlKey: true })
    expect(props.onSelectionChange).toHaveBeenLastCalledWith(new Set(["a", "c"]))
    fireEvent.pointerDown(cell(grid, "a"), { ...pointer, metaKey: true })
    expect(props.onSelectionChange).toHaveBeenLastCalledWith(new Set(["c"]))
    props.onSelectionChange.mockClear()
    fireEvent.pointerDown(cell(grid, "b"), { ...pointer, button: 2, buttons: 2 })
    expect(props.onFocusedRowChange).toHaveBeenLastCalledWith("b")
    expect(props.onSelectionChange).not.toHaveBeenCalled()
    fireEvent.doubleClick(cell(grid, "b"))
    expect(props.onRowActivate).toHaveBeenCalledExactlyOnceWith(props.store.getRow("b"), "b")
  })

  it.each([
    ["button", <button type="button">Inspect</button>],
    ["button icon", <button type="button" aria-label="Inspect"><svg><path data-testid="target" /></svg></button>],
    ["link", <a href="#quote">Inspect</a>],
    ["input", <input aria-label="Note" />],
    ["textarea", <textarea aria-label="Note" />],
    ["select", <select aria-label="Route"><option>Primary</option></select>],
    ["editable", <span contentEditable suppressContentEditableWarning>Note</span>],
    ["focusable", <span tabIndex={0}>Custom</span>],
    ["programmatic focus", <span tabIndex={-1}>Custom</span>],
    ["focusable separator", <span role="separator" tabIndex={0}>Divider</span>],
    ["programmatically focusable separator", <span role="separator" tabIndex={-1}>Divider</span>],
    ["native control with separator role", <button type="button" role="separator">Divider</button>],
    ["marked separator", <span role="separator" data-grid-interaction="control">Divider</span>],
    ["ARIA control", <span role="button">Custom</span>],
    ["fallback ARIA control", <span role="unsupported button">Custom</span>],
    ["abstract ARIA fallback", <span role="widget button">Custom</span>],
    ["mixed-case ARIA fallback", <span role={"unsupported\tBUTTON\nlink"}>Custom</span>],
    ["form-feed ARIA fallback", <span role={"unsupported\fbutton"}>Custom</span>],
    ["removed association-list role", <span role="associationlist button">Custom</span>],
    ["removed association-key role", <span role="associationlistitemkey button">Custom</span>],
    ["removed association-value role", <span role="associationlistitemvalue button">Custom</span>],
    ["doc-backlink fallback", <span role="doc-backlink link">Reference</span>],
    ["doc-biblioref fallback", <span role="doc-biblioref link">Reference</span>],
    ["doc-glossref fallback", <span role="doc-glossref link">Reference</span>],
    ["doc-noteref fallback", <span role="doc-noteref link">Reference</span>],
    ["ARIA composite", <span role="toolbar" aria-label="Quote actions"><span data-testid="target">Actions</span><button type="button">Inspect</button></span>],
    ["label", <label>Accept<input type="checkbox" /></label>],
  ] satisfies [string, ReactNode][])("leaves the %s and its double-click to the consumer", (name, control) => {
    const props = setup(["a"])
    const click = vi.fn(), doubleClick = vi.fn(), bubble = vi.fn()
    render(<div onPointerDown={bubble}><DataGrid {...props} columns={[{ ...columns[0]!, cell: () => <span onClick={click} onDoubleClick={doubleClick}>{control}</span> }]} /></div>)
    const target = screen.queryByTestId("target") ?? cell(screen.getByRole("grid"), "a").firstElementChild!.firstElementChild!.firstElementChild!
    expect(fireEvent.pointerDown(target, pointer)).toBe(true)
    fireEvent.click(target)
    expect(fireEvent.doubleClick(target)).toBe(true)
    expect(click).toHaveBeenCalledTimes(name === "label" ? 2 : 1)
    expect(doubleClick).toHaveBeenCalledTimes(1)
    expect(bubble).toHaveBeenCalledTimes(1)
    expect(props.onSelectionChange).not.toHaveBeenCalled()
    expect(props.onFocusedRowChange).not.toHaveBeenCalled()
    expect(props.onRowActivate).not.toHaveBeenCalled()
  })

  it.each(["status button", "img button", "graphics-symbol button", "doc-tip button", "unknown", "img grid", "link\u00a0button", "lin\u212a", "separator", "separator button", "separator grid"])("keeps plain content with effective role %s in the row", role => {
    const props = setup(["a"])
    render(<DataGrid {...props} columns={[{ ...columns[0]!, cell: () => <span role={role} data-testid="role-target">Reading</span> }]} />)
    const target = screen.getByTestId("role-target")
    fireEvent.pointerDown(target, pointer)
    fireEvent.doubleClick(target)
    expect(props.onSelectionChange).toHaveBeenCalledExactlyOnceWith(new Set(["a"]))
    expect(props.onFocusedRowChange).toHaveBeenCalledExactlyOnceWith("a")
    expect(props.onRowActivate).toHaveBeenCalledExactlyOnceWith(props.store.getRow("a"), "a")
  })

  it.each(["unsupported grid", "widget treegrid"])("excludes a nested %s from outer capture and row actions", role => {
    const props = setup(["a"])
    const view = props.store.createView()
    const touch = vi.spyOn(view, "touch")
    try {
      render(<DataGrid {...props} view={view} columns={[{ ...columns[0]!, cell: () => <div role={role}><span data-testid="role-target">Nested reading</span></div> }]} renderContextMenu={() => <span>Outer action</span>} />)
      const target = screen.getByTestId("role-target")
      fireEvent.pointerDown(target, pointer)
      fireEvent.doubleClick(target)
      fireEvent.keyDown(target, { key: "ArrowDown" })
      expect(fireEvent.contextMenu(target)).toBe(true)
      expect(touch).not.toHaveBeenCalled()
      expect(props.onSelectionChange).not.toHaveBeenCalled()
      expect(props.onFocusedRowChange).not.toHaveBeenCalled()
      expect(props.onRowActivate).not.toHaveBeenCalled()
      expect(screen.queryByText("Outer action")).toBeNull()
    } finally {
      view.dispose()
    }
  })

  it.each([
    ["filter", ["a", "c"]],
    ["insert", ["a", "x", "b", "c"]],
    ["reorder", ["a", "c"]],
    ["filter anchor", ["a", "b", "c"]],
    ["filter target", null],
  ] as const)("uses current membership and order when capture can %s before a range press", (change, expected) => {
    const props = setup()
    const view = props.store.createView({ filter: row => row.px >= 0 })
    const update = () => {
      if (change === "filter") props.store.applyDeltas({ patch: [{ id: "b", fields: { px: -1 } }] })
      if (change === "insert") props.store.applyDeltas({ upsert: [{ id: "x", px: 4 }], order: ["a", "x", "b", "c"] })
      if (change === "reorder") props.store.applyDeltas({ order: ["a", "c", "b"] })
      if (change === "filter anchor") props.store.applyDeltas({ patch: [{ id: "a", fields: { px: -1 } }] })
      if (change === "filter target") props.store.applyDeltas({ patch: [{ id: "c", fields: { px: -1 } }] })
    }
    try {
      render(<div onPointerDownCapture={event => { if (event.shiftKey) update() }}><DataGrid {...props} view={view} /></div>)
      const grid = screen.getByRole("grid")
      fireEvent.pointerDown(cell(grid, "a"), pointer)
      props.onSelectionChange.mockClear()
      fireEvent.pointerDown(cell(grid, "c"), { ...pointer, shiftKey: true })
      if (expected === null) expect(props.onSelectionChange).not.toHaveBeenCalled()
      else expect(props.onSelectionChange).toHaveBeenCalledExactlyOnceWith(new Set(expected))
    } finally {
      view.dispose()
    }
  })

  it.each(["pointer", "keyboard"])("reads the %s range after a focus callback updates membership", input => {
    const props = setup()
    const view = props.store.createView({ filter: row => row.px >= 0 })
    props.onFocusedRowChange.mockImplementation(id => {
      if (id === "c") props.store.applyDeltas({ patch: [{ id: "b", fields: { px: -1 } }] })
    })
    try {
      render(<DataGrid {...props} view={view} />)
      const grid = screen.getByRole("grid")
      fireEvent.pointerDown(cell(grid, "a"), pointer)
      props.onSelectionChange.mockClear()
      if (input === "pointer") fireEvent.pointerDown(cell(grid, "c"), { ...pointer, shiftKey: true })
      else {
        fireEvent.keyDown(grid, { key: "ArrowDown" })
        fireEvent.keyDown(grid, { key: "ArrowDown", shiftKey: true })
      }
      expect(props.onSelectionChange).toHaveBeenCalledExactlyOnceWith(new Set(["a", "c"]))
    } finally {
      view.dispose()
    }
  })

  it.each(["prevent", "stop"])("honors a cell handler that chooses to %s pointer and double-click propagation", method => {
    const props = setup(["a"])
    const handle = (event: { preventDefault(): void; stopPropagation(): void }) => method === "prevent" ? event.preventDefault() : event.stopPropagation()
    render(<DataGrid {...props} columns={[{ ...columns[0]!, cell: () => <span onPointerDown={handle} onDoubleClick={handle}>Claimed</span> }]} />)
    fireEvent.pointerDown(screen.getByText("Claimed"), pointer)
    fireEvent.doubleClick(screen.getByText("Claimed"))
    expect(props.onSelectionChange).not.toHaveBeenCalled()
    expect(props.onFocusedRowChange).not.toHaveBeenCalled()
    expect(props.onRowActivate).not.toHaveBeenCalled()
  })

  it("honors cancellation from an application capture handler", () => {
    const props = setup(["a"])
    render(<div onPointerDownCapture={event => event.preventDefault()} onDoubleClickCapture={event => event.preventDefault()}><DataGrid {...props} /></div>)
    const target = cell(screen.getByRole("grid"), "a")
    fireEvent.pointerDown(target, pointer)
    fireEvent.doubleClick(target)
    expect(props.onSelectionChange).not.toHaveBeenCalled()
    expect(props.onFocusedRowChange).not.toHaveBeenCalled()
    expect(props.onRowActivate).not.toHaveBeenCalled()
  })

  it.each(["control", "independent"])("honors a declared %s host without changing its child actions", ownership => {
    const props = setup(["a"])
    const view = props.store.createView()
    const touch = vi.spyOn(view, "touch")
    const click = vi.fn()
    try {
      render(<DataGrid {...props} view={view} columns={[{ ...columns[0]!, cell: () => <span data-testid="host" data-grid-interaction={ownership}><button onClick={click}>Inspect</button></span> }]} renderContextMenu={() => <span>Row action</span>} />)
      const host = screen.getByTestId("host")
      // A closed shadow tree or pointer-events:none can expose only its host.
      expect(fireEvent.pointerDown(host, pointer)).toBe(true)
      expect(fireEvent.doubleClick(host)).toBe(true)
      expect(fireEvent.contextMenu(host)).toBe(true)
      const button = screen.getByRole("button", { name: "Inspect" })
      fireEvent.keyDown(button, { key: "Home" })
      fireEvent.click(button)
      expect(click).toHaveBeenCalledTimes(1)
      expect(touch).toHaveBeenCalledTimes(ownership === "control" ? 2 : 0)
      expect(props.onSelectionChange).not.toHaveBeenCalled()
      expect(props.onFocusedRowChange).not.toHaveBeenCalled()
      expect(props.onRowActivate).not.toHaveBeenCalled()
      expect(screen.queryByRole("menu")).toBeNull()
      expect(host).not.toHaveAttribute("role")
      expect(host).not.toHaveAttribute("tabindex")
    } finally {
      view.dispose()
    }
  })

  it.each(["nested", "portaled"])("keeps a %s grid's row actions within that grid even with overlapping row ids", placement => {
    const outer = setup(["a", "b"]), inner = setup(["b"])
    const content = <DataGrid {...inner} label="Detail" />
    const portal = document.createElement("div")
    document.body.append(portal)
    try {
      render(<DataGrid {...outer} columns={[{ ...columns[0]!, cell: ({ rowId }) => rowId === "a" ? placement === "nested" ? content : createPortal(content, portal) : rowId }]} />)
      const target = cell(screen.getByRole("grid", { name: "Detail" }), "b")
      fireEvent.pointerDown(target, pointer)
      fireEvent.doubleClick(target)
      expect(inner.onSelectionChange).toHaveBeenCalledExactlyOnceWith(new Set(["b"]))
      expect(inner.onRowActivate).toHaveBeenCalledExactlyOnceWith(inner.store.getRow("b"), "b")
      expect(outer.onSelectionChange).not.toHaveBeenCalled()
      expect(outer.onFocusedRowChange).not.toHaveBeenCalled()
      expect(outer.onRowActivate).not.toHaveBeenCalled()
    } finally {
      portal.remove()
    }
  })

  it("preserves a text editor's draft on double-click without reopening it", () => {
    const props = setup(["a"])
    render(<DataGrid {...props} columns={[{ ...columns[0]!, edit: { parse: text => Number(text) } }]} onEdit={vi.fn()} />)
    fireEvent.doubleClick(cell(screen.getByRole("grid"), "a"))
    const input = screen.getByRole("textbox", { name: "Price" })
    fireEvent.change(input, { target: { value: "123" } })
    props.onFocusedRowChange.mockClear()
    fireEvent.pointerDown(input, pointer)
    fireEvent.doubleClick(input)
    expect(input).toHaveValue("123")
    expect(props.onFocusedRowChange).not.toHaveBeenCalled()
    expect(props.onSelectionChange).not.toHaveBeenCalled()
    expect(props.onRowActivate).not.toHaveBeenCalled()
  })

  it("lets the selection checkbox toggle once without activating its row", () => {
    const props = setup(["a"])
    render(<DataGrid {...props} selectionColumn />)
    const checkbox = screen.getByRole("checkbox", { name: "Select row" })
    fireEvent.pointerDown(checkbox, pointer)
    fireEvent.click(checkbox)
    expect(props.onSelectionChange).toHaveBeenCalledExactlyOnceWith(new Set(["a"]))
    fireEvent.doubleClick(checkbox)
    expect(props.onRowActivate).not.toHaveBeenCalled()
    expect(props.onFocusedRowChange).not.toHaveBeenCalled()
  })

  it("accepts the empty string as a row identity", () => {
    const props = setup([""])
    render(<DataGrid {...props} renderContextMenu={(_rows, ids) => <span>Targets: {JSON.stringify(ids)}</span>} />)
    const target = cell(screen.getByRole("grid"), "")
    fireEvent.pointerDown(target, pointer)
    expect(props.onSelectionChange).toHaveBeenCalledExactlyOnceWith(new Set([""]))
    fireEvent.contextMenu(target)
    expect(props.onFocusedRowChange).toHaveBeenLastCalledWith("")
  })

  it.each(["input", "handled text", "nested grid", "portaled text", "header control"])("keeps the %s context menu out of the enclosing row menu", targetKind => {
    const props = setup(["a"]), inner = setup(["a"])
    const childMenu = vi.fn(), parentCapture = vi.fn(), parentBubble = vi.fn()
    const portal = document.createElement("div")
    document.body.append(portal)
    const content = targetKind === "nested grid" ? <DataGrid {...inner} label="Detail" />
      : targetKind === "portaled text" ? createPortal(<span data-testid="menu-target" onContextMenu={childMenu}>Portaled</span>, portal)
        : targetKind === "handled text" ? <span data-testid="menu-target" onContextMenu={event => { childMenu(); event.preventDefault() }}>Handled</span>
          : <input data-testid="menu-target" aria-label="Note" onContextMenu={childMenu} />
    try {
      render(<div onContextMenuCapture={parentCapture} onContextMenu={parentBubble}><DataGrid {...props} columns={[{ ...columns[0]!, cell: () => content }]} renderContextMenu={() => <span>Outer action</span>} /></div>)
      const target = targetKind === "nested grid" ? cell(screen.getByRole("grid", { name: "Detail" }), "a")
        : targetKind === "header control" ? screen.getByRole("button", { name: "Price column menu" })
          : screen.getByTestId("menu-target")
      expect(fireEvent.contextMenu(target)).toBe(targetKind !== "handled text")
      expect(parentCapture).toHaveBeenCalledTimes(1)
      expect(parentBubble).not.toHaveBeenCalled()
      if (targetKind !== "nested grid" && targetKind !== "header control") expect(childMenu).toHaveBeenCalledTimes(1)
      expect(screen.queryByText("Outer action")).toBeNull()
      expect(props.onSelectionChange).not.toHaveBeenCalled()
      expect(props.onFocusedRowChange).not.toHaveBeenCalled()
    } finally {
      portal.remove()
    }
  })

  it("targets the owned row when opening a keyboard menu beside a nested duplicate id", () => {
    const outer = setup(["a", "b"]), inner = setup(["b"])
    render(<DataGrid {...outer} focusedRowId="b" columns={[{ ...columns[0]!, cell: ({ rowId }) => rowId === "a" ? <DataGrid {...inner} label="Detail" renderContextMenu={() => <span>Inner action</span>} /> : rowId }]} renderContextMenu={(_rows, ids) => <span>Outer: {ids.join(",")}</span>} />)
    fireEvent.keyDown(screen.getByRole("grid", { name: "Quotes" }), { key: "F10", shiftKey: true })
    expect(screen.getByText("Outer: b")).toBeInTheDocument()
    expect(screen.queryByText("Inner action")).toBeNull()
  })

  it.each(["open", "closed"] as const)("opens the focused row's keyboard menu within a shadow root (%s)", mode => {
    const id = "b"
    const props = setup(["a", id])
    const host = document.createElement("div")
    document.body.append(host)
    const container = document.createElement("div")
    host.attachShadow({ mode }).append(container)
    const { unmount } = render(<DataGrid {...props} focusedRowId={id} renderContextMenu={(_rows, ids) => <span>Shadow target: {ids.join(",")}</span>} />, { container })
    try {
      fireEvent.keyDown(within(container).getByRole("grid"), { key: "F10", shiftKey: true })
      expect(screen.getByText(`Shadow target: ${id}`)).toBeInTheDocument()
      expect(props.onFocusedRowChange).toHaveBeenLastCalledWith(id)
    } finally {
      unmount()
      host.remove()
    }
  })

  it("lets a second touch cancel the menu's pending long press", () => {
    vi.useFakeTimers()
    const props = setup(["a"])
    try {
      render(<DataGrid {...props} columns={[columns[0]!, { key: "note", header: "Note", width: 100, accessor: () => "", cell: () => <input aria-label="Note" /> }]} renderContextMenu={() => <span>Long press action</span>} />)
      const first = { identifier: 1, clientX: 20, clientY: 20 }
      const second = { identifier: 2, clientX: 100, clientY: 20 }
      fireEvent.touchStart(cell(screen.getByRole("grid"), "a"), { touches: [first], changedTouches: [first] })
      act(() => vi.advanceTimersByTime(100))
      fireEvent.touchStart(screen.getByRole("textbox", { name: "Note" }), { touches: [first, second], changedTouches: [second] })
      act(() => vi.advanceTimersByTime(1000))
      expect(screen.queryByText("Long press action")).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(["contained", "portaled"])("preserves document touch delivery from a %s control without starting the row menu", placement => {
    vi.useFakeTimers()
    const props = setup(["a"])
    const portal = document.createElement("div")
    document.body.append(portal)
    const nativePointer = vi.fn(), nativeTouch = vi.fn(), reactBubble = vi.fn(), child = vi.fn()
    document.addEventListener("pointerdown", nativePointer)
    document.addEventListener("touchstart", nativeTouch)
    try {
      const control = <input aria-label="Touch note" onPointerDown={child} onTouchStart={child} />
      render(<div onPointerDown={reactBubble} onTouchStart={reactBubble}><DataGrid {...props} columns={[{ ...columns[0]!, cell: () => placement === "portaled" ? createPortal(control, portal) : control }]} renderContextMenu={() => <span>Unexpected row menu</span>} /></div>)
      const input = screen.getByRole("textbox", { name: "Touch note" })
      expect(fireEvent.pointerDown(input, { ...pointer, pointerType: "touch" })).toBe(true)
      const first = { identifier: 1, clientX: 100, clientY: 100 }
      expect(fireEvent.touchStart(input, { touches: [first], changedTouches: [first] })).toBe(true)
      expect(nativePointer).toHaveBeenCalledTimes(1)
      expect(nativeTouch).toHaveBeenCalledTimes(1)
      expect(child).toHaveBeenCalledTimes(2)
      expect(reactBubble).not.toHaveBeenCalled()
      act(() => vi.advanceTimersByTime(1000))
      expect(screen.queryByText("Unexpected row menu")).toBeNull()
      expect(props.onSelectionChange).not.toHaveBeenCalled()
      expect(props.onFocusedRowChange).not.toHaveBeenCalled()
    } finally {
      document.removeEventListener("pointerdown", nativePointer)
      document.removeEventListener("touchstart", nativeTouch)
      portal.remove()
      vi.useRealTimers()
    }
  })

  // A browser has React dispatch a touch inside a shadow portal twice, from the shadow root and then from its host.
  // Radix clears a long press on every pass but arms one native event only once, so only the host's pass may reach
  // the menu trigger. happy-dom delivers the shadow root's pass alone, which is the one the grid has to hold back.
  it.each(["open", "closed"] as const)("holds a touch's shadow-root pass in a %s shadow portal back from the row menu", mode => {
    const props = setup(["a"])
    const host = document.createElement("div")
    const shadow = host.attachShadow({ mode })
    const plain = createRef<HTMLSpanElement>()
    const reactBubble = vi.fn()
    const content = <div ref={node => { node?.append(host) }}>{createPortal(<span ref={plain}>Plain shadow quote</span>, shadow)}</div>
    render(<div onPointerDown={event => reactBubble(event.target)}><DataGrid {...props} columns={[{ ...columns[0]!, cell: () => content }]} renderContextMenu={() => <span>Row action</span>} /></div>)
    fireEvent.pointerDown(plain.current!, { ...pointer, pointerType: "touch" })
    expect(reactBubble).not.toHaveBeenCalled()
    fireEvent.pointerDown(plain.current!, pointer)
    expect(reactBubble).toHaveBeenCalledExactlyOnceWith(plain.current)
  })

  it.each(["nested", "portaled"])("isolates a %s grid's reorder hold and tail pause", placement => {
    const outer = setup(["a", "b"]), inner = setup(["b"])
    const outerView = outer.store.createView(), innerView = inner.store.createView()
    const outerTouch = vi.spyOn(outerView, "touch"), innerTouch = vi.spyOn(innerView, "touch")
    const portal = document.createElement("div")
    document.body.append(portal)
    try {
      const detail = <DataGrid {...inner} view={innerView} label="Detail" />
      render(<DataGrid {...outer} view={outerView} preset="tape" columns={[{ ...columns[0]!, cell: ({ rowId }) => rowId === "a" ? placement === "nested" ? detail : createPortal(detail, portal) : rowId }]} />)
      const innerGrid = screen.getByRole("grid", { name: "Detail" })
      fireEvent.pointerDown(cell(innerGrid, "b"), pointer)
      fireEvent.keyDown(innerGrid, { key: "Home" })
      expect(innerTouch).toHaveBeenCalledTimes(2)
      expect(outerTouch).not.toHaveBeenCalled()
      act(() => outer.store.applyDeltas({ upsert: [{ id: "c", px: 3 }] }))
      expect(screen.getByRole("grid", { name: "Quotes" }).querySelector("[data-grid-behind]")).toBeNull()
    } finally {
      outerView.dispose()
      innerView.dispose()
      portal.remove()
    }
  })

  it.each(["control", "prevented", "stopped"])("retains the reorder hold and tail pause for a contained %s press", kind => {
    vi.useFakeTimers()
    const props = setup(["a", "b"])
    const view = props.store.createView({ comparator: (a, b) => b.px - a.px, reorderHoldMs: 1000 })
    try {
      render(<DataGrid {...props} view={view} preset="tape" columns={[{ ...columns[0]!, cell: ({ rowId }) => <button onPointerDown={event => { if (kind === "prevented") event.preventDefault(); if (kind === "stopped") event.stopPropagation() }}>Inspect {rowId}</button> }]} />)
      fireEvent.pointerDown(screen.getByRole("button", { name: "Inspect a" }), pointer)
      act(() => props.store.applyDeltas({ patch: [{ id: "a", fields: { px: 9 } }], upsert: [{ id: "c", px: 3 }] }))
      expect(view.getIds()).toEqual(["b", "a", "c"])
      expect(screen.getByRole("grid").querySelector("[data-grid-behind]")).toHaveTextContent("1 new")
      expect(props.onSelectionChange).not.toHaveBeenCalled()
      act(() => vi.advanceTimersByTime(1000))
      expect(view.getIds()).toEqual(["a", "c", "b"])
    } finally {
      view.dispose()
      vi.useRealTimers()
    }
  })

  it.each(["removed", "filtered"])("ignores a row that was %s during application capture", disappearance => {
    const props = setup(["a", "b"])
    const view = props.store.createView({ filter: row => row.px > 0 })
    try {
      render(<div onPointerDownCapture={() => props.store.applyDeltas(disappearance === "removed" ? { remove: ["b"] } : { patch: [{ id: "b", fields: { px: 0 } }] })}><DataGrid {...props} view={view} /></div>)
      fireEvent.pointerDown(cell(screen.getByRole("grid"), "b"), pointer)
      expect(view.getIds()).toEqual([])
      expect(props.onSelectionChange).not.toHaveBeenCalled()
      expect(props.onFocusedRowChange).not.toHaveBeenCalled()
    } finally {
      view.dispose()
    }
  })

  it.each(["single", "none"] as const)("keeps ordinary %s selection behavior", selectionMode => {
    const props = setup()
    render(<DataGrid {...props} selectionMode={selectionMode} />)
    const grid = screen.getByRole("grid")
    fireEvent.pointerDown(cell(grid, "a"), pointer)
    fireEvent.pointerDown(cell(grid, "c"), { ...pointer, shiftKey: true })
    expect(props.onFocusedRowChange).toHaveBeenLastCalledWith("c")
    if (selectionMode === "single") expect(props.onSelectionChange).toHaveBeenLastCalledWith(new Set(["c"]))
    else expect(props.onSelectionChange).not.toHaveBeenCalled()
  })

  it("keeps a selected row's menu targets and honors controlled selection refusal", () => {
    const props = setup()
    const selection = new Set(["a", "c"])
    const menu = vi.fn((_rows: Quote[], ids: string[]) => <span>Targets: {ids.join(",")}</span>)
    const { rerender } = render(<DataGrid {...props} selection={selection} renderContextMenu={menu} />)
    const grid = screen.getByRole("grid")
    fireEvent.pointerDown(cell(grid, "c"), { ...pointer, button: 2, buttons: 2 })
    fireEvent.contextMenu(cell(grid, "c"))
    expect(menu).toHaveBeenLastCalledWith([props.store.getRow("a"), props.store.getRow("c")], ["a", "c"], "c")
    expect(props.onSelectionChange).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" })
    fireEvent.pointerDown(cell(grid, "b"), pointer)
    expect(props.onSelectionChange).toHaveBeenCalledExactlyOnceWith(new Set(["b"]))
    expect(cell(grid, "a").parentElement).toHaveAttribute("aria-selected", "true")
    expect(cell(grid, "b").parentElement).toHaveAttribute("aria-selected", "false")
    rerender(<DataGrid {...props} selection={new Set(["b"])} renderContextMenu={menu} />)
    expect(cell(grid, "a").parentElement).toHaveAttribute("aria-selected", "false")
    expect(cell(grid, "b").parentElement).toHaveAttribute("aria-selected", "true")
  })

  it("opens the menu on the right-clicked row while a parent that controls focus keeps it elsewhere", () => {
    const props = setup()
    const menu = vi.fn((_rows: Quote[], ids: string[]) => <span>Targets: {ids.join(",")}</span>)
    render(<DataGrid {...props} focusedRowId="a" renderContextMenu={menu} />)
    const grid = screen.getByRole("grid")
    fireEvent.pointerDown(cell(grid, "c"), { ...pointer, button: 2, buttons: 2 })
    fireEvent.contextMenu(cell(grid, "c"))
    expect(props.onFocusedRowChange).toHaveBeenLastCalledWith("c")
    expect(menu).toHaveBeenLastCalledWith([props.store.getRow("c")], ["c"], "c")
  })

  it("opens the keyboard's menu on the focused row, not on the row a pointer last pressed", () => {
    const props = setup()
    const menu = vi.fn((_rows: Quote[], ids: string[]) => <span>Targets: {ids.join(",")}</span>)
    render(<DataGrid {...props} focusedRowId="a" renderContextMenu={menu} />)
    const grid = screen.getByRole("grid")
    fireEvent.pointerDown(cell(grid, "c"), pointer)
    fireEvent.keyDown(grid, { key: "F10", shiftKey: true })
    expect(menu).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), "a")
  })

  it("opens a touch's long-press menu on the touched row while a parent that controls focus keeps it elsewhere", () => {
    vi.useFakeTimers()
    const props = setup()
    const menu = vi.fn((_rows: Quote[], ids: string[]) => <span>Long press: {ids.join(",")}</span>)
    try {
      render(<DataGrid {...props} focusedRowId="a" renderContextMenu={menu} />)
      const grid = screen.getByRole("grid")
      const touch = { identifier: 1, clientX: 20, clientY: 20 }
      fireEvent.pointerDown(cell(grid, "b"), { ...pointer, pointerType: "touch" })
      fireEvent.touchStart(cell(grid, "b"), { touches: [touch], changedTouches: [touch] })
      act(() => vi.advanceTimersByTime(1000))
      expect(screen.getByText("Long press: b")).toBeInTheDocument()
      expect(menu).toHaveBeenLastCalledWith([props.store.getRow("b")], ["b"], "b")
    } finally {
      vi.useRealTimers()
    }
  })

  it("keeps row subscriptions local after pointer interaction", () => {
    const props = setup()
    const renderCell = vi.fn(({ row }: { row: Quote }) => <span>{row.px}</span>)
    render(<DataGrid {...props} columns={[{ ...columns[0]!, cell: renderCell }]} />)
    fireEvent.pointerDown(cell(screen.getByRole("grid"), "a"), pointer)
    renderCell.mockClear()
    act(() => props.store.applyDeltas({ patch: [{ id: "b", fields: { px: 7 } }] }))
    expect(renderCell).toHaveBeenCalledTimes(1)
    expect(renderCell.mock.calls[0]![0].row.id).toBe("b")
    expect(within(cell(screen.getByRole("grid"), "b")).getByText("7")).toBeInTheDocument()
  })
})
