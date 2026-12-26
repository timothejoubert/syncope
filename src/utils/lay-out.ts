import type { Position } from '~/constants/graph'

interface Box { id: string, width: number, height: number }

const GAP = 24
/** Room for the cables. */
const CABLES = 96

const COLUMNS = 3

/** Sources in a first column, then effects in columns of similar height. */
export function layOut(sources: Box[], effects: Box[]): Record<string, Position> {
    const share = effects.reduce((sum, { height }) => sum + height + GAP, 0) / COLUMNS
    const columns: Box[][] = Array.from({ length: COLUMNS }, () => [])
    let filled = 0
    for (const box of effects) {
        // The middle of the box decides, so a tall one does not drag a whole column down.
        columns[Math.min(Math.floor((filled + box.height / 2) / share), COLUMNS - 1)]?.push(box)
        filled += box.height + GAP
    }
    const positions: Record<string, Position> = {}
    let x = 0
    for (const column of [sources, ...columns]) {
        let y = 0
        for (const { id, height } of column) {
            positions[id] = { x, y }
            y += height + GAP
        }
        if (column.length) x += Math.max(...column.map(({ width }) => width)) + CABLES
    }
    return positions
}
