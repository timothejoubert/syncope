import type { Position } from '~/constants/graph'

interface Box { id: string, width: number, height: number }

const GAP = 24
/** Room for the cables. */
const CABLES = 96

const COLUMNS = 3

/** Sources in a first column, waves in a second one, since they go from sources to effects, then effects in columns of similar height. */
export function layOut(sources: Box[], waves: Box[], effects: Box[]): Record<string, Position> {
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
    for (const column of [sources, waves, ...columns]) {
        let y = 0
        for (const { id, height } of column) {
            positions[id] = { x, y }
            y += height + GAP
        }
        if (column.length) x += Math.max(...column.map(({ width }) => width)) + CABLES
    }
    return positions
}

/** Moves down what a node now covers by growing, and what that covers in turn. Nodes already overlapping stay put. */
export function makeRoom(boxes: (Box & Position)[], id: string, formerHeight: number): Record<string, Position> {
    const moved: Record<string, Position> = {}
    const grown = boxes.find(box => box.id === id)
    if (!grown) return moved
    const below = boxes.filter(box => box.id !== id && box.y >= grown.y + formerHeight).sort((a, b) => a.y - b.y)
    const settled = [grown]
    for (const box of below) {
        const covering = settled.filter(({ x, y, width, height }) => x < box.x + box.width && box.x < x + width && box.y < y + height)
        if (!covering.length) continue
        const y = Math.max(...covering.map(({ y, height }) => y + height)) + GAP
        moved[box.id] = { x: box.x, y }
        settled.push({ ...box, y })
    }
    return moved
}
