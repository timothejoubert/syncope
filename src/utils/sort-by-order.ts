/** Sorts names by a saved order. The ones it lacks come last, in alphabetical order. */
export function sortByOrder(names: string[], order: string[]) {
    const rank = (name: string) => order.includes(name) ? order.indexOf(name) : order.length
    return [...names].sort().sort((a, b) => rank(a) - rank(b))
}
