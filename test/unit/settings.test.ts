import { describe, expect, it } from 'vitest'
import { shaderConstants } from '~/engine/shader-constants'
import source from '~/engine/pattern.frag?raw'

describe('settings', () => {
    it('declares every constant the shader uses', () => {
        const used = source.match(/\b(?:SHAPE|GRID|FIELD|EFFECT)_[A-Z]+\b/g) ?? []
        expect(used.length).toBeGreaterThan(10)
        for (const name of used) expect(shaderConstants()).toContain(`const int ${name} =`)
    })
})
