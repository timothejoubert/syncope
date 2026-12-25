/** Pairs each marked drop with the closest detected one. Times are in seconds. */
export function matchDrops(marked: number[], detected: number[], tolerance = 2) {
    const left = [...detected]
    let found = 0
    for (const mark of marked) {
        const distances = left.map(time => Math.abs(time - mark))
        const closest = Math.min(...distances)
        if (closest > tolerance) continue
        left.splice(distances.indexOf(closest), 1)
        found++
    }
    return { found, missed: marked.length - found, extra: left.length }
}
