import { act, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState, type ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ContextMenuItem } from "@/components/ui/context-menu"
import type { ColumnDef } from "@/registry/tradecn/ui/data-grid"
import { NULL_TOKEN, formatDv01, formatSigned } from "@/registry/tradecn/lib/format"
import { createRowStore } from "@/registry/tradecn/lib/row-store"
import { Positions, formatPosition, positionSide, positionsColumns, positionsTotals, withSign, type PositionRow } from "@/registry/tradecn/ui/positions"

const ROWS: PositionRow[] = [
  { id: "zn", book: "Rates", instrument: "ZN", position: 120, quantityUnit: "contracts", average: 110.25, mark: 110.5, dayPnl: 12_500, totalPnl: 30_000, risk: 8_400 },
  { id: "ty", book: "Rates", instrument: "T 4 1/8 05/15/34", position: -25_000_000, average: 99.5, mark: 99.25, dayPnl: -62_500, totalPnl: -12_000, risk: -21_000 },
  { id: "fv", book: "Rates", instrument: "FV", position: 0, quantityUnit: "contracts", average: null, mark: 107.125, dayPnl: 0, totalPnl: null, risk: null },
]

const RECT = { width: 900, height: 200 }

// Module-level, as the docs say to memoize: the counting test proves it free.
const moduleRowProps = (row: PositionRow) => (row.id === "zn" ? { "data-rule": "steady" } : undefined)

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "animate", { configurable: true, writable: true, value: vi.fn(() => ({ cancel: vi.fn(), currentTime: 0, onfinish: null })) })
  for (const [prop, size] of [["offsetWidth", RECT.width], ["offsetHeight", RECT.height]] as const) {
    Object.defineProperty(HTMLElement.prototype, prop, {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains("overflow-auto") ? size : 0
      },
    })
  }
})
afterEach(() => vi.restoreAllMocks())

describe("Positions descriptions", () => {
  it("says its side and then a row rule's words, neither hiding the other", () => {
    const store = createRowStore<PositionRow>({ getRowId: (r) => r.id })
    store.applyDeltas({ upsert: ROWS })
    render(<Positions store={store} initialRect={RECT} rules={{ columns: [{ id: "big", column: "risk", when: { op: "lt", value: "0" }, tone: "down", target: "row", label: "Short risk" }] }} />)
    expect(document.querySelector("[data-row-id='ty']")).toHaveAttribute("aria-description", "short, Short risk")
    expect(document.querySelector("[data-row-id='zn']")).toHaveAttribute("aria-description", "long")
  })
})

describe("the position's words", () => {
  it("prints the position signed in its unit, millions of notional or a count, and zero flat with no sign", () => {
    expect(formatPosition(ROWS[0]!)).toBe("+120")
    expect(formatPosition(ROWS[1]!)).toBe("−25mm")
    expect(formatPosition({ id: "x", instrument: "x", position: 2_500_000 })).toBe("+2.5mm")
    expect(formatPosition(ROWS[2]!)).toBe("0")
    expect(formatPosition({ id: "x", instrument: "x", position: -3, quantityUnit: "contracts" })).toBe("−3")
    expect(positionSide(120)).toBe("long")
    expect(positionSide(-1)).toBe("short")
    expect(positionSide(0)).toBe("flat")
  })

  it("lays out book, instrument, position, average, mark, both P&Ls, and the risk column under the desk's name", () => {
    const columns = positionsColumns({ riskHeader: "DV01" })
    expect(columns.map((c) => c.key)).toEqual(["book", "instrument", "position", "average", "mark", "dayPnl", "totalPnl", "risk"])
    expect(columns.find((c) => c.key === "instrument")).toMatchObject({ frozen: "left" })
    expect(columns.find((c) => c.key === "risk")?.header).toBe("DV01")
    expect(columns.find((c) => c.key === "dayPnl")?.format?.(-62_500, ROWS[1]!)).toBe("−62,500")
    expect(columns.find((c) => c.key === "mark")?.format?.(null, ROWS[2]!)).toBe("–")
  })

  it("totals the P&Ls and the risk of the rows shown, counts the positions, and leaves a total with nothing in it blank", () => {
    const totals = positionsTotals()
    expect(totals.instrument!(ROWS)).toBe("3 positions")
    expect(totals.instrument!([ROWS[0]!])).toBe("1 position")
    expect(totals.dayPnl!(ROWS)).toBe("−50,000")
    expect(totals.totalPnl!(ROWS)).toBe("+18,000")
    expect(totals.risk!(ROWS)).toBe("−12,600")
    expect(totals.risk!([ROWS[2]!])).toBe("–")
    expect(totals.position).toBeUndefined()
    // A formatter of the desk's that drops the plus gets it back, in a cell and in a total: the sign is the channel the color is not.
    const bp = positionsTotals({ pnl: (v) => `${v / 1000}k` })
    expect(bp.dayPnl!(ROWS)).toBe("-50k")
    expect(bp.totalPnl!(ROWS)).toBe("+18k")
    expect(withSign(4000, "$4.00K")).toBe("+$4.00K")
    expect(withSign(-4000, "-$4.00K")).toBe("-$4.00K")
    expect(withSign(0, "$0")).toBe("$0")
    expect(withSign(5, "+5")).toBe("+5")
  })
})

// Module-level, so the rows keep their identity across renders.
const idLabel = (row: PositionRow) => row.id

describe("Positions", () => {
  it("names each row by its instrument, which holds while its mark ticks, and takes your name instead", () => {
    const store = createRowStore<PositionRow>({ getRowId: (r) => r.id })
    store.applyDeltas({ upsert: [...ROWS, { id: "ub", instrument: "UB", position: 3, quantityUnit: "contracts" }] })
    const { rerender } = render(<Positions store={store} initialRect={RECT} />)
    const name = (id: string) => document.querySelector(`[role='row'][data-row-id='${id}']`)?.getAttribute("aria-label")
    expect([name("zn"), name("ub")]).toEqual(["ZN", "UB"])
    act(() => store.applyDeltas({ patch: [{ id: "zn", fields: { mark: 111 } }] }))
    expect(name("zn")).toBe("ZN")
    rerender(<Positions store={store} initialRect={RECT} getRowLabel={idLabel} />)
    expect(name("zn")).toBe("zn")
  })

  it("does not re-render rows when the parent re-renders with a memoized getRowProps", async () => {
    const user = userEvent.setup()
    let cellRenders = 0
    const probe: ColumnDef<PositionRow>[] = [...positionsColumns<PositionRow>({}), { key: "probe", header: "Probe", width: 40, accessor: () => 0, cell: () => ((cellRenders += 1), (<i>p</i>)) }]
    const store = createRowStore<PositionRow>({ getRowId: (r) => r.id })
    store.applyDeltas({ upsert: ROWS })
    function Parent() {
      const [n, setN] = useState(0)
      return (
        <>
          <button onClick={() => setN(n + 1)}>parent {n}</button>
          <Positions store={store} initialRect={RECT} columns={probe} getRowProps={moduleRowProps} renderContextMenu={() => <ContextMenuItem>Act</ContextMenuItem>} />
        </>
      )
    }
    render(<Parent />)
    const before = cellRenders
    expect(before).toBeGreaterThan(0)
    await user.click(screen.getByRole("button", { name: /parent/ }))
    expect(cellRenders).toBe(before)
  })

  it("a new getRowProps reaches rows already on screen, and an open menu follows the renderer in the same render", async () => {
    const store = createRowStore<PositionRow>({ getRowId: (r) => r.id })
    store.applyDeltas({ upsert: ROWS })
    const { rerender } = render(<Positions store={store} initialRect={RECT} renderContextMenu={() => <ContextMenuItem>Old action</ContextMenuItem>} />)
    const row = document.querySelector<HTMLElement>("[data-row-id='ty']")!
    expect(row).not.toHaveAttribute("data-rule")
    rerender(<Positions store={store} initialRect={RECT} getRowProps={(r) => (r.id === "ty" ? { "data-rule": "watch" } : undefined)} renderContextMenu={() => <ContextMenuItem>Old action</ContextMenuItem>} />)
    expect(document.querySelector<HTMLElement>("[data-row-id='ty']")!).toHaveAttribute("data-rule", "watch")
    // Open first, swap the renderer while the menu is open, assert in that same
    // render: a wrapper that reads a ref published by an effect shows the old
    // item here and catches up only one render later.
    fireEvent.contextMenu(document.querySelector("[data-row-id='ty']")!.firstElementChild as HTMLElement)
    expect(await screen.findByRole("menuitem", { name: "Old action" })).toBeInTheDocument()
    rerender(<Positions store={store} initialRect={RECT} getRowProps={(r) => (r.id === "ty" ? { "data-rule": "watch" } : undefined)} renderContextMenu={() => <ContextMenuItem>New action</ContextMenuItem>} />)
    expect(screen.getByRole("menuitem", { name: "New action" })).toBeInTheDocument()
  })

  it("renders the book with the sign printed and the side named, colors by direction, and totals in the footer", () => {
    const store = createRowStore<PositionRow>({ getRowId: (r) => r.id })
    store.applyDeltas({ upsert: ROWS })
    render(<Positions store={store} riskHeader="DV01" initialRect={RECT} />)
    const grid = screen.getByRole("grid", { name: "Positions" })
    expect(document.querySelector("[data-slot='tradecn-positions']")).toBeInTheDocument()
    expect(grid).toHaveAttribute("data-preset", "blotter")
    expect(grid).not.toHaveAttribute("aria-multiselectable")
    const cell = (id: string, key: string) => document.querySelector<HTMLElement>(`[data-row-id="${id}"] [data-col="${key}"]`)!
    const position = cell("ty", "position").querySelector("[data-side]")!
    expect(position).toHaveTextContent("−25mm")
    expect(position).toHaveAttribute("data-side", "short")
    expect(position.className).toContain("text-down")
    expect(cell("zn", "position").querySelector("[data-side]")).toHaveAttribute("data-side", "long")
    expect(cell("zn", "position").querySelector("[data-side]")!.className).toContain("text-up")
    expect(cell("fv", "position").querySelector("[data-side]")).toHaveAttribute("data-side", "flat")
    expect(cell("zn", "dayPnl")).toHaveTextContent("+12,500")
    expect(cell("zn", "dayPnl").querySelector("span > span")!.className).toContain("text-up")
    expect(cell("ty", "totalPnl").querySelector("span > span")!.className).toContain("text-down")
    expect(cell("fv", "totalPnl")).toHaveTextContent("–")
    expect(cell("ty", "risk")).toHaveTextContent("−21,000")
    expect(screen.getByRole("columnheader", { name: /DV01/ })).toBeInTheDocument()
    // The row names its side to a screen reader; a flat one says nothing.
    expect(document.querySelector("[data-row-id='ty']")).toHaveAttribute("data-state", "short")
    expect(document.querySelector("[data-row-id='ty']")).toHaveAttribute("aria-description", "short")
    expect(document.querySelector("[data-row-id='fv']")).toHaveAttribute("data-state", "flat")
    expect(document.querySelector("[data-row-id='fv']")).not.toHaveAttribute("aria-description")
    // The footer: totals of what is shown, recomputed when a mark moves the P&L.
    const footer = grid.querySelector("[data-grid-footer]")!
    expect(footer.querySelector("[data-col='instrument']")).toHaveTextContent("3 positions")
    expect(footer.querySelector("[data-col='dayPnl']")).toHaveTextContent("−50,000")
    expect(footer.querySelector("[data-col='position']")).toHaveTextContent("")
    act(() => store.applyDeltas({ patch: [{ id: "ty", fields: { mark: 99.75, dayPnl: 62_500 } }] }))
    expect(footer.querySelector("[data-col='dayPnl']")).toHaveTextContent("+75,000")
    expect(cell("ty", "dayPnl")).toHaveTextContent("+62,500")
  })

  it("takes the desk's own formats and totals, and none at all", () => {
    const store = createRowStore<PositionRow>({ getRowId: (r) => r.id })
    store.applyDeltas({ upsert: ROWS })
    const { rerender } = render(<Positions store={store} initialRect={RECT} pnl={(v) => `${Math.round(v / 1000)}k`} price={(v) => v.toFixed(3)} totals={{ dayPnl: () => "custom" }} />)
    const grid = screen.getByRole("grid", { name: "Positions" })
    expect(document.querySelector("[data-row-id='zn'] [data-col='dayPnl']")).toHaveTextContent("+13k")
    expect(document.querySelector("[data-row-id='zn'] [data-col='mark']")).toHaveTextContent("110.500")
    expect(grid.querySelector("[data-grid-footer] [data-col='dayPnl']")).toHaveTextContent("custom")
    rerender(<Positions store={store} initialRect={RECT} totals={false} />)
    expect(grid.querySelector("[data-grid-footer]")).toBeNull()
  })
})

describe("signed cells paint the sign their text prints", () => {
  const shown = (key: "dayPnl" | "totalPnl" | "risk" | "position", row: PositionRow, options = {}) => {
    const column = positionsColumns<PositionRow>(options).find((c) => c.key === key)
    const { container, unmount } = render(<>{column?.cell?.({ row, value: column.accessor(row), rowId: "x" })}</>)
    const result = { text: container.textContent, up: container.querySelector(".text-up") !== null, down: container.querySelector(".text-down") !== null }
    unmount()
    return result
  }
  const base: PositionRow = { id: "x", instrument: "X", position: 1 }

  it("prints a figure that rounds to zero without a sign, and a non-finite one as the null token, painting neither", () => {
    expect(shown("dayPnl", { ...base, dayPnl: 0.4 })).toEqual({ text: "0", up: false, down: false })
    expect(shown("totalPnl", { ...base, totalPnl: -0.4 })).toEqual({ text: "0", up: false, down: false })
    expect(shown("risk", { ...base, risk: Infinity })).toEqual({ text: NULL_TOKEN, up: false, down: false })
    expect(shown("dayPnl", { ...base, dayPnl: 0.5 })).toEqual({ text: "+1", up: true, down: false })
    expect(shown("position", { ...base, position: 0.4, quantityUnit: "contracts" })).toEqual({ text: "0", up: false, down: false })
    expect(shown("position", { ...base, position: 400 })).toEqual({ text: "0mm", up: false, down: false })
    expect(positionsTotals().dayPnl?.([{ ...base, dayPnl: 0.3 }, { ...base, dayPnl: 0.1 }])).toBe("0")
    expect(shown("position", { ...base, position: -0.4, quantityUnit: "contracts" })).toEqual({ text: "0", up: false, down: false })
    expect(shown("position", { ...base, position: -0 })).toEqual({ text: "0mm", up: false, down: false })
  })

  it("paints a figure whose sign prints after a currency symbol by that sign", () => {
    // nl-NL prints the minus after the symbol, "$ −1.234", with a no-break space between them.
    const dutch = (value: number) => formatDv01(value, { locale: "nl-NL" })
    const options = { risk: dutch }
    expect(shown("risk", { ...base, risk: -1234 }, options)).toEqual({ text: dutch(-1234), up: false, down: true })
    expect(shown("risk", { ...base, risk: 1234 }, options)).toEqual({ text: `+${dutch(1234)}`, up: true, down: false })
    expect(shown("risk", { ...base, risk: -0.4 }, options)).toEqual({ text: dutch(0), up: false, down: false })
  })

  it("shows a right-to-left locale's rounded zero as its zero, in the cell and the footer", () => {
    // ar-EG prints U+061C ahead of a negative's minus and nothing ahead of zero.
    const arabic = (value: number) => formatDv01(value, { locale: "ar-EG" })
    const options = { risk: arabic }
    expect(shown("risk", { ...base, risk: -0.4 }, options)).toEqual({ text: arabic(0), up: false, down: false })
    expect(shown("risk", { ...base, risk: -1234 }, options)).toMatchObject({ up: false, down: true })
    expect(positionsTotals(options).risk?.([{ ...base, risk: -0.3 }, { ...base, risk: -0.1 }])).toBe(arabic(0))
  })

  it("paints a right-to-left locale's figures by the sign they print", () => {
    const options = { pnl: (value: number) => formatSigned(value, { locale: "ar-EG" }) }
    expect(shown("dayPnl", { ...base, dayPnl: -1.5 }, options)).toMatchObject({ up: false, down: true })
    expect(shown("dayPnl", { ...base, dayPnl: 1.5 }, options)).toMatchObject({ up: true, down: false })
    expect(shown("dayPnl", { ...base, dayPnl: 0.004 }, options)).toMatchObject({ up: false, down: false })
  })

  // A figure that rounds to zero prints no sign, so it is painted neither way: a day P&L of -0.4 is "0", not down.
  const agrees = (node: ReactNode) => {
    const { container, unmount } = render(<>{node}</>)
    const text = container.textContent ?? ""
    const painted = container.querySelector(".text-up") ? "up" : container.querySelector(".text-down") ? "down" : "neither"
    unmount()
    return { text, painted, printed: text.startsWith("+") ? "up" : /^[\u2212-]/.test(text) ? "down" : "neither" }
  }

  it("P&L and risk, in the default whole numbers and in a caller's two decimals", () => {
    const twoDecimals = (value: number) => formatSigned(value, { decimals: 2 })
    for (const columns of [positionsColumns<PositionRow>(), positionsColumns<PositionRow>({ pnl: twoDecimals, risk: twoDecimals })]) {
      for (const key of ["dayPnl", "totalPnl", "risk"] as const) {
        const column = columns.find((c) => c.key === key)
        for (const value of [0.4, -0.4, 0.004, -0.004, 0.49, -0.49, 0.5, -0.5, 0, -0, 12_500, -62_500, null]) {
          const row: PositionRow = { id: "x", instrument: "X", position: 1 }
          row[key] = value
          const { text, painted, printed } = agrees(column?.cell?.({ row, value, rowId: "X" }))
          expect(painted, `${key} ${value} prints "${text}"`).toBe(printed)
        }
      }
    }
  })

  it("the position, in contracts and in notional", () => {
    const column = positionsColumns<PositionRow>().find((c) => c.key === "position")
    for (const position of [0.4, -0.4, 0, -0, 120, -120, 400, -400, 25_000_000, -25_000_000]) {
      for (const quantityUnit of ["contracts", "notional"] as const) {
        const row: PositionRow = { id: "x", instrument: "X", position, quantityUnit }
        const { text, painted, printed } = agrees(column?.cell?.({ row, value: position, rowId: "X" }))
        expect(painted, `${position} ${quantityUnit} prints "${text}"`).toBe(printed)
      }
    }
  })
})
