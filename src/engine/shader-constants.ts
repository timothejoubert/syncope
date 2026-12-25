import { CHOICE_KEYS, CHOICES } from '~/constants/settings'

export const optionIndex = (options: object, option: string) => Object.keys(options).indexOf(option)

/** `const int SHAPE_TAPER = 0;`… so the shader never relies on hand-written numbers. */
export const shaderConstants = () => CHOICE_KEYS.flatMap(key =>
    Object.keys(CHOICES[key].options).map((option, i) => `const int ${`${key}_${option}`.toUpperCase()} = ${i};`)).join('\n')
