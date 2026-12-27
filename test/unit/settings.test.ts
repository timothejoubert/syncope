import { describe, expect, it } from 'vitest'
import { ACTION_STAGES, CHOICES, keysOf } from '~/constants/settings'
import { shaderConstants } from '~/engine/shader-constants'
import source from '~/engine/pattern.frag?raw'

describe('settings', () => {
    it('declares every constant the shader uses', () => {
        const used = source.match(/\b(?:SHAPE|GRID|FIELD|EFFECT)_[A-Z]+\b/g) ?? []
        expect(used.length).toBeGreaterThan(10)
        for (const name of used) expect(shaderConstants()).toContain(`const int ${name} =`)
    })

    it('gives every action a stage, in the same order', () => {
        expect(ACTION_STAGES.flatMap(({ options }) => options)).toEqual(keysOf(CHOICES.effect.options))
    })
})
