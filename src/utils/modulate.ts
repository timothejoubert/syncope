import { isLevel, type Input, type Source } from '~/constants/graph'
import type { Limits } from '~/constants/motions'
import { keysOf, type Settings } from '~/constants/settings'
import { clamp } from '~/utils/clamp'
import type { GraphSession } from '~/utils/parse-graph'
import { createConditionTracker } from '~/utils/track-conditions'
import { withoutDisabled } from '~/utils/without-disabled'

/** Trips made so far by each timed source. */
export type Phases = Record<string, number>
/** Smoothed level heard by each sound source, from 0 to 1. */
export type Heard = Record<string, number>
/** What each source sends, from 0 to 1. */
export type Outputs = Record<string, number>

/** Same input, same draw: undoing or reopening a preset finds the same image. */
function draw(seed: number, index: number) {
    const value = Math.sin(seed * 37.719 + index * 12.9898) * 43758.5453
    return value - Math.floor(value)
}

function gate(level: number, [low, high]: Limits) {
    // Equal thresholds make a switch.
    if (low === high) return level >= high ? 1 : 0
    return clamp((level - low) / (high - low), 0, 1)
}

/** `progress` goes from 0 to 1 between two starts. */
function beat({ beats, curve }: Extract<Source, { type: 'rhythm' }>, progress: number) {
    if (curve === 'ramp') return progress
    if (curve === 'sine') return (1 - Math.cos(progress * 2 * Math.PI)) / 2
    return (1 - Math.min(progress * beats, 1)) ** 2
}

function outputOf(source: Source, level: number, phase: number, seed: number) {
    if (source.type === 'sound') return gate(level, source.thresholds)
    if (source.type === 'rhythm') return beat(source, phase - Math.floor(phase))
    if (source.type === 'alternate') return (1 - Math.cos(phase * Math.PI)) / 2
    const path = seed + source.path * 5.3
    const trip = Math.floor(phase)
    const progress = phase - trip
    const from = draw(path, trip)
    return from + (draw(path, trip + 1) - from) * progress * progress * (3 - 2 * progress)
}

export const readSources = (sources: Source[], heard: Heard, phases: Phases, seed: number): Outputs =>
    Object.fromEntries(sources.map(source => [source.id, outputOf(source, heard[source.id] ?? 0, phases[source.id] ?? 0, seed)]))

/** Weighted average, so that the limits hold whatever the number of sources. */
export function follow({ limits: [low, high], parts }: Input, outputs: Outputs) {
    let sum = 0
    let total = 0
    for (const { source, weight, isInverted } of parts) {
        const output = outputs[source] ?? 0
        sum += weight * (isInverted ? 1 - output : output)
        total += weight
    }
    return low + (high - low) * sum / total
}

/** Settings as shown: a linked setting follows its source and ignores its own value. */
export function modulate({ settings, inputs }: Pick<GraphSession, 'settings' | 'inputs'>, outputs: Outputs): Settings {
    const live = { ...settings }
    for (const key of keysOf(inputs)) {
        const input = inputs[key]
        // The level of a wave is not a setting: it travels.
        if (input && !isLevel(key)) live[key] = follow(input, outputs)
    }
    return live
}

/** The image before anything moves, for thumbnails. */
export function atRest(stored: GraphSession) {
    const session = withoutDisabled(stored)
    const outputs = readSources(session.sources, {}, {}, session.settings.seed)
    // A pulse starts at its peak, which would hide the image under a flash.
    for (const { id, type } of session.sources) if (type === 'rhythm') outputs[id] = 0
    const conditions = createConditionTracker()
    conditions.advance(session, outputs, session.settings, Infinity)
    return modulate({ settings: session.settings, inputs: conditions.apply(session.inputs) }, outputs)
}
