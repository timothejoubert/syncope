/** Constant number of decimals, so that a moving value does not jitter. */
export function formatValue(value: number, step: number) {
    const digits = step < 1 ? 2 : 0
    return value.toLocaleString('fr', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}
