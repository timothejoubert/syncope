/** File name of a preset: lowercase letters, digits and dashes only. */
export const slugify = (label: string) => label
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
