/**
 * Levels moving away from the centre, one cell further per step at speed 1.
 * `history[0]` is the level now. The next ones sit at `offset`, `offset + 1`…: without that part of a cell, a slow wave jerks.
 */
export function createWave(length: number) {
    const history = new Float32Array(length)
    let offset = 0

    return {
        history,
        get offset() {
            return offset
        },
        advance(level: number, speed: number) {
            const former = history[0] ?? 0
            const start = offset
            offset += speed
            for (let i = 1; offset >= 1; i++, offset--) {
                history.copyWithin(2, 1, length - 1)
                // A fast wave crosses several cells per step: they get the levels in between.
                history[1] = former + (level - former) * (i - start) / speed
            }
            history[0] = level
        },
    }
}
