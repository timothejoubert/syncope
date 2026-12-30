/** The index before or after `index`, looping. From none (-1), forward gives the first and back the last. */
export function stepIndex(index: number, step: 1 | -1, length: number) {
    const from = index < 0 && step < 0 ? 0 : index
    return (from + step + length) % length
}
