/**
 * The five frequency bands the Frequency HUD shows and the beat detector listens to. One definition drives both, so
 * a band's label, its bar and what it triggers on always agree. Each band is a band-pass filter (see AudioStream), so
 * the edges are real frequencies. The HUD's toggles choose which of them can set off a beat.
 *
 * Rough guide to where things live: kick thump and bass guitar in bass, snare body in lo, clap body in mid, snare crack
 * and clap snap (and the kick's click) in hi, hats and cymbals in air. Bass guitar, guitars and vocals overlap the drum
 * ranges, so what tells a hit from a held note is the detector looking for sudden rises, not the band edges.
 */
type OnsetBandSpec = {
    label: string;
    lowHz: number;
    highHz: number;
    /** Analysis window. The lowest bands need longer ones: a 40Hz wave is only ~1 cycle in 21ms. */
    windowSamples: number;
};
declare const ONSET_BANDS: OnsetBandSpec[];
declare const MAX_BAND_WINDOW_SAMPLES: number;
/** Used until the HUD (or a saved setting) says otherwise: the kick (bass) and the snare/clap (hi), no hats. */
declare const DEFAULT_ENABLED_BANDS: boolean[];
/**
 * A saved selection only applies if it is one on/off value per band: one made for an older layout would map to the
 * wrong bands, and anything that came back from the server that is not a boolean could read as "on".
 */
declare const isValidBandSelection: (selection: unknown) => selection is boolean[];

/**
 * What counts as a beat, defined once: a drum onset found by the OnsetDetector (a sudden rise in the low band for the
 * kick or the mid band for snare and clap, past an adaptive bar, outside the Ignore Time of the previous beat). `fresh` is true only on the frame it is detected,
 * `value` then decays from 1 to 0, and `active` stays true while it is still high. `energy` is the full-band energy at
 * the hit, which scales the glow. Every effect that keys off a beat (Hopalong, Julia) reads this.
 */
type BeatState = {
    fresh: boolean;
    active: boolean;
    value: number;
    energy: number;
};
declare const NO_BEAT: BeatState;
/** beat.value above this counts as "still in the beat". */
declare const BEAT_ACTIVE_LEVEL = 0.8;
type BandSample = {
    level: number;
    /** How loud the band has been lately (jumps up instantly, forgets over ~20s). Bars are drawn relative to it. */
    loudness: number;
    /** The level the band had to pass to count as a hit. */
    trigger: number;
    /** True on the frame the band's level first clears its trigger (see OnsetDetector), for each band's own onsets. */
    rising?: boolean;
};
type BeatSample = {
    t: number;
    bands: BandSample[];
    /** Index of the band that set off a beat on this frame, or null. */
    beatBand: number | null;
    /** The band the last beat belongs to after all, on the frame a lower band's own hit shows it (see OnsetReading.rebandTo), or null. */
    rebandTo?: number | null;
};
type BeatTimeline = {
    /** The monitor's own history, oldest first: read it where it is called and do not keep it, since it keeps growing and being trimmed. */
    samples: readonly BeatSample[];
};
/** Rolling record of what the detector saw and when it fired, for the audio HUDs. */
declare class BeatMonitor {
    private readonly clock;
    private samples;
    private lastBeatTime;
    private beatTimes;
    private bandOnsets;
    private readonly listeners;
    /** `clock` is what the read-time trims (`getBeatTimes`, `getBandOnsets`) measure against, in the same ms as the samples' `t`. */
    constructor(clock?: () => number);
    record: (sample: BeatSample) => void;
    /** Calls `listener` on the frame each beat is detected, so a consumer can react without polling every frame. Returns the unsubscribe. */
    subscribe: (listener: () => void) => (() => void);
    getTimeline: () => BeatTimeline;
    /** When the detector last fired, or null if it has not. A cheap read for anything that only needs to know a beat just landed; the timeline copies every sample. */
    getLastBeatTime: () => number | null;
    /** When each recent beat landed (the last few seconds' worth), oldest first, for reading a tempo from. */
    getBeatTimes: () => readonly number[];
    /** Each band's own onsets over the last few seconds (ms, oldest first), one list per band: what the kick, the snare and the hats are doing, which the merged beats cannot say. */
    getBandOnsets: () => ReadonlyArray<readonly number[]>;
    private recordBandOnsets;
    private trim;
}

/**
 * The noise floor gate. Steady noise (a fan, room hiss) makes a narrow band's level swing a few dB from one window to the next on its own:
 * the bass band is only 110 Hz wide and read over 46 ms, so a fan read as 39 bass hits a minute against the 3 dB rise test alone. Each band
 * also follows its own floor (a running low percentile of its level), and a hit has to stand this far above it. Noise sits on its floor;
 * a kick stands well clear of the quieter moments between kicks.
 */
type OnsetDetectorOptions = {
    /** How far over the band's floor a hit must be, in dB. 0 turns the gate off. */
    floorMarginDb: number;
    /** Which percentile of the band's level the floor follows (0 to 1). */
    floorQuantile: number;
    /** How fast the floor moves, in dB per second. */
    floorRateDbPerS: number;
    /**
     * A bass hit also needs the lo band (150 to 500 Hz) to rise this much (dB over its own recent maximum) within the last few frames.
     * A kick's boom comes with its body; a swing of rumble in the bass band alone, which narrowband noise makes all the time, does not. 0 is off.
     */
    bassNeedsLoDb: number;
};
declare const DEFAULT_ONSET_OPTIONS: OnsetDetectorOptions;
type OnsetParams = {
    /** Which bands may set off a beat (the Frequency HUD toggles). Disabled bands are still tracked, just not heard. */
    enabledBands: boolean[];
    /** The Threshold slider: higher asks for a bigger jump over the recent maximum. */
    sensitivity: number;
    /** Time after a beat during which another can't fire (the Ignore Time slider). */
    ignoreMs: number;
    /** How long the beat value takes to fall from 1 to 0. */
    decayMs: number;
    /** Whether a steady rhythm is being heard (the tempo tracker shows a tempo). False turns on the noise gates in OnsetDetectorOptions; leaving it out keeps them off. */
    rhythm?: boolean;
};
type BandReading = {
    /** The band's level (% of full scale). */
    level: number;
    /** How loud the band has been lately. */
    loudness: number;
    /** The level the band had to pass to count as a hit. */
    trigger: number;
    /** True on the frame this band's level first clears its trigger, whether or not the band may set off a beat (each band's own onsets). */
    rising: boolean;
};
type OnsetReading = {
    beat: BeatState;
    bands: BandReading[];
    /** Which band set off the beat on this frame, or null. */
    beatBand: number | null;
    /** True on the frame an analysis beat fires (ANALYSIS_ONSET), whatever the user's settings. */
    analysisBeat: boolean;
    /**
     * The band the last beat belongs to after all, on the frame that shows it (null otherwise): a kick's click reaches the hi band a frame or
     * two before its boom reaches the bass band (whose window is twice as long), so the hi band fires first. When a lower enabled band's own
     * hit lands within REBAND_MS after, the beat was that band's. Only what the HUDs color a hit by; the beat's timing stays.
     */
    rebandTo: number | null;
};
declare class OnsetDetector {
    private readonly trackers;
    private readonly options;
    private clockMs;
    private lastBeatMs;
    private lastAnalysisBeatMs;
    private lastBeatBand;
    private beatEnergy;
    constructor(bandCount: number, options?: Partial<OnsetDetectorOptions>);
    update: (levels: number[], deltaMs: number, fullBandEnergy: number, params: OnsetParams) => OnsetReading;
}

/** What the hits are doing against the beat, when that is clear enough to name. */
type TempoPattern = 'four on the floor' | 'half time' | 'double time' | 'sixteenths' | 'dembow' | 'syncopated';
/** A tempo guessed from when drum onsets were detected. */
type TempoEstimate = {
    bpm: number;
    /** The rhythm the hits make against the beat, or null when they do not line up on a beat well enough to say. */
    pattern: TempoPattern | null;
    /** Share (0 to 1) of the gaps between onsets that sit within `TOLERANCE` of the beat period or the onsets' grid step: 1 is a perfectly steady beat. */
    consistency: number;
    onsets: number;
};
/** The thresholds the pattern is named with (see DEFAULT_PATTERN_OPTIONS). Exposed so the offline evaluation can tune them. */
type PatternOptions = {
    /** A pattern is only named when the onsets line up on the grid at least this well. */
    minAlignment: number;
    /** How far from a beat (share of a beat) a hit still counts as on it. */
    onBeat: number;
    /** How much of the run a pattern has to explain to be named. Lower than perfect, because the detector adds and misses hits on real music. */
    shareOnBeat: number;
    shareBeatsHit: number;
    shareSameParity: number;
    shareEvenGaps: number;
    shareDembow: number;
};
declare const DEFAULT_PATTERN_OPTIONS: PatternOptions;
/**
 * The tempo of a run of drum onsets (times in ms, oldest first), or null when there are too few to say.
 * The beat period is the one the onsets line up on best (any onset can sit on it, not only neighbors a beat apart), so syncopation,
 * a missed beat or hits on the off-beat do not throw the estimate off. Consistency is how many of the gaps are one beat (or one grid step) long.
 */
declare const estimateTempo: (onsetTimesMs: readonly number[], patternOptions?: Partial<PatternOptions>) => TempoEstimate | null;

type TempoTrackerOptions = {
    /** Each band's onset is its rise over a follower of its level with this time constant. */
    onsetTauMs: number;
    /** How much onset strength each reading looks at. */
    windowMs: number;
    /** How often a reading is made. */
    readEveryMs: number;
    /** How long the running score remembers (exponential). */
    memoryMs: number;
    /** The prior: a log-normal bump around this tempo, this many octaves wide. */
    priorBpm: number;
    priorOctaves: number;
    /** How much each band (bass, lo, mid, hi, air) counts in the onset strength. In dance music the kick sets the beat; hats are where dotted and shuffled patterns live. */
    bandWeights: readonly number[];
    /** Weights of 2, 3 and 4 periods in a period's score. */
    harmonics: readonly number[];
    /** Weight of half the period (a real beat is usually subdivided: hats on the eighths). A period of a beat and a half, which a two-step kick makes, is not. */
    subdivision: number;
    /** A different peak has to beat the shown one by this ratio, for this many readings in a row, to take over. */
    switchRatio: number;
    switchReadings: number;
    /** Within this share of the shown tempo, a new reading is the same tempo drifting, and it is followed this fast (0 to 1 per reading). */
    sameTempo: number;
    follow: number;
    /** Under this peak sharpness, or this periodicity strength (the best period's running score), there is no rhythm to read; the tempo is
     * held for this long, then dropped. Noise (white, pink, brown, a fan) never scored over 0.53; music sits around 1. */
    minConfidence: number;
    minStrength: number;
    holdMs: number;
    /** No reading until this share of the window has audio, and a first tempo shows only after this many readings in a row with a rhythm. */
    firstWindowShare: number;
    firstLockReadings: number;
};
declare const DEFAULT_TEMPO_OPTIONS: TempoTrackerOptions;
type TempoReading = {
    bpm: number;
    /** How clearly the beat stands out (the shown peak's score over the mean score), 0 to about 1. */
    confidence: number;
    /** How periodic the onsets are at all: the running score of the best period (a correlation, 0 for noise, rising with a steady beat). */
    strength: number;
};
declare class TempoTracker {
    private readonly options;
    private readonly times;
    private readonly strength;
    private readonly lastDb;
    private readonly bandMean;
    private lastT;
    private startT;
    private nextRead;
    private readonly running;
    private runningReady;
    private readonly prior;
    private readonly scoreScale;
    private shownLag;
    private challengerLag;
    private challengerReadings;
    private lastRhythm;
    private rhythmReadings;
    private reading;
    private readonly grid;
    private readonly acf;
    constructor(options?: Partial<TempoTrackerOptions>);
    /** Adds one frame: the five onset-band levels (% of full scale). The beat flag is not used; the tracker reads the levels itself. */
    push: (t: number, levels: readonly number[], _beat?: boolean) => void;
    /** The tempo to show, or null when there is none (not enough rhythm yet, or none for a long while). */
    getBpm: () => number | null;
    getReading: () => TempoReading | null;
    /** The beat period in ms the shown tempo stands for, or null. */
    getPeriodMs: () => number | null;
    /** The onset strength of recent frames (when each frame was, and its strength), oldest first. Not copies: read them where they are called. */
    getOnsets: () => {
        times: readonly number[];
        strength: readonly number[];
    };
    private read;
    private decide;
    private refine;
}

type GruLayer = {
    /** (3 x hidden) x inputs, row-major, gates reset, update, new. */
    weight_ih: number[];
    /** (3 x hidden) x hidden. */
    weight_hh: number[];
    bias_ih: number[];
    bias_hh: number[];
};
type BeatNetModel = {
    inputs: number;
    hidden: number;
    hopMs: number;
    slowTauMs: number;
    fastTauMs: number;
    floorDb: number;
    layers: GruLayer[];
    /** 2 x hidden: beat, downbeat. */
    outWeight: number[];
    outBias: number[];
};
/** The trained network (beat-net-model.json), for BeatGrid's phase. */
declare const BEAT_NET_MODEL: BeatNetModel;
type BeatActivation = {
    /** The hop's time (ms, the clock of the frames). */
    t: number;
    /** How likely a beat is on this hop, 0 to 1. */
    beat: number;
    downbeat: number;
};

type GridState = {
    /** Beats since the grid locked, counting the current one. */
    beat: number;
    /** 1 to 4: the current beat's place in its bar. */
    beatInBar: number;
    /** 1 to 8: the current bar's place in its 8-bar phrase. */
    barInPhrase: number;
    periodMs: number;
    lastBeatMs: number;
    nextBeatMs: number;
    /** How clearly each layer stands out, 0 to 1 (the best hypothesis against the mean of the others). */
    downbeatConfidence: number;
    phraseConfidence: number;
};
type BeatGridOptions = {
    phaseWindowMs: number;
    phaseEveryMs: number;
    /** How much of a small phase error is corrected each update, and what counts as small (share of a beat). */
    phaseFollow: number;
    phaseJump: number;
    /** A large error has to persist this many updates before the clock re-anchors. */
    phaseJumpUpdates: number;
    /** A jump to near the off-beat (an error over this share of a beat) waits offbeatJumpScale times as long: hi-hats pull the clock there. */
    offbeatJump: number;
    offbeatJumpScale: number;
    /** Memory of the downbeat and phrase evidence, in bars. */
    downbeatMemoryBars: number;
    phraseMemoryBars: number;
    /** A different downbeat takes over once it has led for this many bars; a different phrase line, for phraseSwitchBars. */
    switchBars: number;
    phraseSwitchBars: number;
    /** How much the beat network's downbeat output counts toward beat 1, against the fitted cues (0: not at all). */
    netDownbeatWeight: number;
    /** How late the onsets arrive after the sound that makes them (band filters and level windows), taken off the beat times. Left out, it
     * is LATENCY_MS, or BEAT_NET_LATENCY_MS when the tempo tracker reads the beat network (which fires closer to the sound). */
    latencyMs: number;
};
declare const DEFAULT_GRID_OPTIONS: BeatGridOptions;
declare class BeatGrid {
    private readonly tempo;
    private readonly options;
    private anchor;
    private nextBeat;
    private beatCount;
    private jumpRuns;
    private nextPhase;
    private readonly bins;
    private readonly bandSums;
    private frames;
    private readonly lastDb;
    private readonly recent;
    private lastBeatMs;
    private readonly followers;
    private readonly beatProfiles;
    private readonly beatRises;
    private readonly beatCues;
    private readonly downbeat;
    private readonly phrase;
    private downbeatPosition;
    private phrasePosition;
    private barCount;
    private lastBeatInBar;
    private lastBeatPosition;
    private barStartRise;
    private readonly barProfiles;
    private readonly barRises;
    private readonly barCues;
    private readonly barSum;
    private barBeats;
    private state;
    private readonly net;
    private readonly netTimes;
    private readonly netBeat;
    private readonly netDown;
    private readonly netDownbeat;
    private readonly netBonus;
    private lastActivation;
    constructor(tempo: TempoTracker, options?: Partial<BeatGridOptions>, beatNet?: BeatNetModel | null);
    private addActivation;
    /** The beat network's last hop (null without one): how likely a beat and a downbeat are right now. */
    getActivation: () => BeatActivation | null;
    /** Adds one frame (call after the tempo tracker's push for the same frame). Returns true on the frame a beat lands. */
    push: (t: number, levels: readonly number[]) => boolean;
    private scheduleNext;
    getState: () => GridState | null;
    private rise;
    private updatePhase;
    private onBeat;
    private addNetDownbeat;
    private netBonusScores;
    private onBar;
}

type TreeNode = [feature: number, threshold: number, left: number, right: number] | [value: number];
type Booster = {
    baseline: number[];
    treesPerIteration: number;
    trees: TreeNode[][];
};
type SectionModelData = {
    features: string[];
    memorySeconds: number[];
    stage1: Booster;
    stage2: Booster;
    boundary?: Booster;
};

type SongSection = 'intro' | 'quiet' | 'groove' | 'buildup' | 'turnaround' | 'break' | 'drop' | 'outro';
type SectionState = {
    section: SongSection;
    /** How loud the song is right now against its own recent peak, 0 to 1. */
    intensity: number;
    /** How far into a typical buildup we are, 0 to 1. Zero outside a buildup. */
    buildupProgress: number;
    /** How long the current section has lasted. */
    sinceMs: number;
    /** How many songs the tracker has seen start since it began (1 for the first). Goes up on every song change. */
    songIndex: number;
    /** How long the current song has been going (an estimate: it is counted from when the tracker thinks the song began), or null until it looks like a song is playing. */
    songMs: number | null;
    /** Drops heard in this song so far. Goes up by one on the slot a drop lands, so a change in it is the drop event. */
    dropCount: number;
    /** How long since the last drop in this song, or null before the first. */
    sinceDropMs: number | null;
    /** How sure the model is of a buildup or break while one is shown (its smoothed probability), 1 for the other sections. */
    confidence: number;
};
type SectionSample = {
    t: number;
    /** Band levels (% of full scale), in ONSET_BANDS order: bass, lo, mid, hi, air. */
    levels: readonly number[];
    /** True on the frame a beat was detected. */
    beat: boolean;
    /** The BPM the tempo tracker shows now (null for none). Left out, the tempo-change cue for a new song is off. */
    bpm?: number | null;
    /** The beat grid's state on this frame (beat-grid.ts), when the app runs one. The model reads where the moment sits in the bar and phrase. */
    grid?: GridState | null;
};
/** One closed slot of the history, with the section that was shown for it. */
type SectionSlot = {
    t: number;
    total: number;
    low: number;
    mid: number;
    high: number;
    beats: number;
    section: SongSection;
};
/**
 * Decoder settings that can be overridden, for testing variants offline (scripts/section-eval/run.mts --tuning). The app uses the defaults.
 *
 * A turnaround is the music cutting out during a buildup: the whole mix far under the song's top level with the bass gone, for a moment. It is
 * a real, visible moment, but not a drop forecast: measured live and out of fold, about 1 in 4 is followed by a drop (with about 2 s of
 * warning); the rest are stops inside a build that carries on, or builds that turn into a break. Lowering the drop threshold around one made
 * drop detection slightly worse, so it does not (turnaroundDropThreshold and fillDropThreshold stay null). Looking back at whole songs, a stop
 * after a buildup that comes back up lands on a drop about 6 times in 10, but whether it comes back is exactly what is not known yet live.
 */
type SectionTuning = {
    /** Drop threshold, and the stricter one while a buildup or break is still showing. */
    dropThreshold: number;
    dropContextThreshold: number;
    /** Drop threshold during a turnaround and for a moment after the music comes back (null: no special threshold). */
    turnaroundDropThreshold: number | null;
    turnaroundDropWindowMs: number;
    /** Drop threshold for a moment after a stop that was not a turnaround (a fill), or null for none. */
    fillDropThreshold: number | null;
    /** What counts as a stop: the whole mix and the bass this far under the song's top level, for this many slots. */
    stopTotalDb: number;
    stopBassDb: number;
    stopSlots: number;
    /** A stop counts as a turnaround while a buildup is showing (or this soon after), and for at most this long. */
    turnaroundAfterBuildupMs: number;
    turnaroundMaxMs: number;
    /** The music is back once the whole mix is over this. */
    turnaroundLeaveDb: number;
    /** A new song on a change of tempo (see tempo-change.ts): this far from the song's tempo (null: the cue is off), not near an octave, 3:2, 4:3 or their inverses, held this long. */
    tempoMinChange: number | null;
    tempoHarmonicTolerance: number;
    tempoHoldMs: number;
    /**
     * While an outro shows and for this long after it ends, the boundary model needs only this (null: no special threshold). An outro is often
     * right, and then the next song came in under a boundary probability just short of the usual threshold. Calling a new song whenever an
     * outro ends with the music coming back up was tried and reset the clock 0.17 times a song: a false outro is usually a bridge into the
     * next drop.
     */
    outroBoundaryThreshold: number | null;
    outroWindowMs: number;
    /**
     * The phrase-line prior: while the beat grid is locked and its phrase confidence is at least phraseLineMinConfidence, the drop threshold
     * moves by phraseLineDropOffset within phraseLineBeats beats of an 8-bar line and by offPhraseDropOffset elsewhere (decode.py tunes them).
     */
    phraseLineBeats: number;
    phraseLineDropOffset: number;
    offPhraseDropOffset: number;
    phraseLineMinConfidence: number;
};
/** One recorded 50 ms tick: when it closed, the mean power of each band, the beats in it and the BPM shown. Enough to replay a session exactly. */
type SectionTick = {
    t: number;
    power: number[];
    beats: number;
    bpm?: number | null;
};
declare class SectionTracker {
    private features;
    private readonly slots;
    private readonly recording;
    private beatTimes;
    private lastT;
    private sums;
    private frames;
    private beats;
    private readonly scores;
    private readonly smoothed;
    private smoothedReady;
    private readonly memoryBuild;
    private readonly memoryBreak;
    private stage2Input;
    private model;
    private readonly tuning;
    private decoded;
    private sectionStart;
    private shownSection;
    private shownStart;
    private buildRun;
    private breakRun;
    private lastDrop;
    private lastSetup;
    private lastBuildup;
    private turnaroundStart;
    private lastTurnaroundEnd;
    private lastFillEnd;
    private stopRun;
    private phraseOffset;
    private dropCount;
    private hadBuildupOrDrop;
    private outro;
    private lastOutro;
    private songStart;
    private songIndex;
    private songConfirmed;
    private confirmSlots;
    private beatsThisSong;
    private silenceBoundary;
    private readonly tempoCue;
    private bpm;
    private state;
    /**
     * With no `model` the tracker idles (pushes are ignored, the state stays `quiet`) until `setModel`: the shipped model is a lazy chunk
     * (`loadSectionModel`), so nothing here pays for it until it is wanted. `tuning` is for evaluating variants offline and for tests.
     */
    constructor(model?: SectionModelData | null, tuning?: Partial<SectionTuning>);
    /** Starts the tracker on `model`. Frames pushed before it were ignored. */
    setModel: (model: SectionModelData) => void;
    private static emptyState;
    push: ({ t, levels, beat, bpm, grid }: SectionSample) => void;
    /** Replays one recorded tick (see getRecording): the same path as live frames from the tick on. */
    pushTick: ({ t, power, beats, bpm }: SectionTick) => void;
    getState: () => SectionState;
    /** Every 50 ms tick of the last 40 minutes at most, oldest first. Builds the list each call: for an export, not every frame. */
    getRecording: () => SectionTick[];
    /** The closed slots of the last two minutes, oldest first. Not a copy: read it where it is called. */
    getHistory: () => readonly SectionSlot[];
    reset: () => void;
    private record;
    private closeSlot;
    private runModel;
    private trackStop;
    private phraseLineOffset;
    private dropThreshold;
    private baseDropThreshold;
    private decode;
    private boundaryThreshold;
    private afterSetup;
    private enter;
    private show;
    private startSong;
    private checkSongPlaying;
    private intensity;
}

/**
 * The shipped section model (about 290 KB of trees), fetched on first call and cached. It is a dynamic import so bundlers keep it out of
 * the main entry as a chunk of its own; give it to `SectionTracker.setModel`, or let `createAnalysers` do that.
 */
declare const loadSectionModel: () => Promise<SectionModelData>;

/**
 * The file a listening session is saved to: every 50 ms tick the tracker saw (the mean power of each band and the beats in it), so it can
 * be replayed through the tracker offline exactly as it ran (scripts/section-eval/replay-log.mts). Version 1 held 250 ms slots, which is
 * too coarse for the features the tracker now uses.
 */
type SectionLog = {
    version: 2;
    tickMs: number;
    savedAt: string;
    ticks: readonly SectionTick[];
};
declare const buildSectionLog: (ticks: readonly SectionTick[], savedAt?: Date) => SectionLog;

/** A dense layer: `weights[out][in]`. */
type Layer = {
    weights: number[][];
    bias: number[];
};
/** A one-hidden-layer network with its input standardization, as drum-train.py, riser-train.py and sweep-train.py write it. */
type MlpModel = {
    features: string[];
    mean: number[];
    scale: number[];
    hidden: Layer;
    output: Layer;
};
declare const sigmoid: (score: number) => number;
declare const dense: ({ weights, bias }: Layer, input: readonly number[]) => number[];
/** The raw scores of a standardized input: tanh hidden layer, then the output layer. */
declare const forward: ({ hidden, output }: Pick<MlpModel, "hidden" | "output">, scaled: readonly number[]) => number[];
/** `(value - mean) / scale` per input, in the model's order. */
declare const standardize: ({ mean, scale }: Pick<MlpModel, "mean" | "scale">, values: readonly number[]) => number[];
/**
 * Throws unless every vector of `model` is sized for its inputs: one mean, scale and hidden weight per feature, one hidden bias per hidden
 * unit, one output weight per hidden unit and one output bias per output (standardize and dense would read a missing entry as a default).
 */
declare const checkMlpShape: (model: MlpModel, what: string) => void;
/** Where each of the model's inputs sits in `names` (the detector's full feature list). Throws on a name the detector does not know. */
declare const inputIndexes: (model: Pick<MlpModel, "features">, names: readonly string[], what: string) => number[];
/**
 * Throws unless a model's inputs are `expected` (the same names in the same order: the detector builds its feature vector in that order and
 * the model's weights are applied by position) and every vector in `sized` has one entry per input. For models injected through the public
 * API, which would otherwise score the wrong inputs without an error.
 */
declare const checkInputLayout: (what: string, features: readonly string[], expected: readonly string[], sized: Record<string, readonly number[]>) => void;
/** Throws unless `values` has `length` entries. */
declare const checkLength: (what: string, name: string, values: readonly unknown[], length: number) => void;
/** The probability from a single-output model, reading `features[indexes[i]]` as its i-th input. */
declare const scoreProbability: (model: MlpModel, indexes: readonly number[], features: readonly number[]) => number;
/** Least-squares slope (per step) and R squared of `values` against their index. */
declare const fit: (values: readonly number[]) => {
    slope: number;
    r2: number;
};

declare const DRUM_SENSITIVITY = 2;
declare const DRUM_KINDS: readonly ["kick", "hat", "snare", "clap"];
type DrumKind = (typeof DRUM_KINDS)[number];
/** `thresholds`: how sure the model has to be for each drum, chosen on held-out folds (drum-train.py). */
type DrumHitModel = {
    kinds: string[];
    features: string[];
    mean: number[];
    scale: number[];
    hidden: Layer;
    output: Layer;
    thresholds: number[];
};
/** The bundled drum model (drum-hit-model.json); `DrumHits` takes another as its second argument, with the same inputs (checkDrumModel). */
declare const DRUM_HIT_MODEL: DrumHitModel;
/**
 * Where each drum's hits sit in frequency (Hz), for placing its light under the Frequency HUD: the band centres on a log scale, weighted by
 * the power a hit adds to each, median over hits in the test clips. Kick and snare read the same on every set of clips measured (79 to 88 and
 * 390 to 400 Hz), the clap between 1.2 and 1.8 kHz; the hats, whose air-band burst has mostly decayed by the time a candidate is read, only
 * read clearly on clean hits with nothing else in the mix (5 kHz).
 */
declare const DRUM_CENTER_HZ: Record<DrumKind, number>;
/** Every candidate, as the model saw it: for replaying clips offline and retraining (drum-eval.mts). */
type DrumCandidate = {
    t: number;
    features: number[];
    probabilities: number[];
    kinds: DrumKind[];
};
/**
 * Throws unless `model` fits the vector drumFeatures builds: the bundled model's inputs in its order, one mean, scale and hidden weight per
 * input, one output weight per hidden unit, and one output and threshold per kind. Checked once per model.
 */
declare const checkDrumModel: (model: DrumHitModel) => void;
/** How sure a model has to be for each drum (0 to 1), by drum: its trained thresholds, what `DrumHits` starts with. */
declare const defaultDrumThresholds: (model?: DrumHitModel) => Record<DrumKind, number>;
/**
 * Runs every frame beside the beat detector, on the raw band levels, with a fixed rise (DRUM_SENSITIVITY). No noise gates: the roll is only read
 * while the tempo tracker shows a tempo, which is when the beat detector's gates are off too.
 */
declare class DrumHits {
    private readonly onCandidate?;
    private readonly model;
    private readonly trackers;
    private readonly hits;
    private readonly rollHits;
    private readonly last;
    private readonly historyT;
    private readonly historyPower;
    private head;
    private count;
    private readonly pending;
    private firstT;
    private thresholds;
    constructor(onCandidate?: ((candidate: DrumCandidate) => void) | undefined, model?: DrumHitModel);
    /** How sure the model has to be for each drum (0 to 1): the model's own until setThresholds changes them. */
    getThresholds: () => Readonly<Record<DrumKind, number>>;
    /**
     * Changes how sure the model has to be for the drums given (0 to 1, a value outside clamped to it), from the next candidate called; for
     * tuning by ear. The model is not changed: a candidate's probabilities are the same, only which drums they call.
     */
    setThresholds: (thresholds: Partial<Record<DrumKind, number>>) => void;
    push: (t: number, levels: readonly number[], dtMs: number, sensitivity: number) => void;
    /** Each drum's hits over the last few seconds (ms, oldest first), in DRUM_KINDS order. Not a copy: do not keep it. */
    getHits: () => ReadonlyArray<readonly number[]>;
    /** The snare's and the clap's hits, the ones the snare roll is read from (roll-rate.ts). Not a copy: do not keep it. */
    getRollHits: () => ReadonlyArray<readonly number[]>;
    /** When each drum last hit (the time of the candidate's first edge), or null before the first. */
    getLastHits: () => Record<DrumKind, number | null>;
    private listOf;
    private classify;
    private record;
    private powerBefore;
}

/** The note value the drums are rolling at: 4 is quarter notes, 8 eighths, 16 sixteenths (or faster). Read from the snare's and the clap's hits (beatsense's DrumHits). */
type RollLevel = 4 | 8 | 16;
/**
 * The note value the snare is playing right now, read from its recent hits and the beat length, or null when it is not rolling
 * (fewer than three hits lately, or the last one is more than a beat old). The gap between the newest few hits is compared with the
 * beat: about 1 is quarter notes, a half eighths, a quarter (or less) sixteenths. Slower than quarters (a backbeat, two beats apart) reads
 * as null. It needs the tempo; without one there is nothing to measure against.
 */
declare const rollLevel: (hitLists: ReadonlyArray<readonly number[]>, periodMs: number | null, nowMs: number) => RollLevel | null;
/**
 * The roll as it is shown and steered by: `rollLevel` read every frame, held so it does not flicker (see ENTER_BEATS and LEAVE_BEATS).
 */
declare class RollReader {
    private shown;
    private lastSeenMs;
    private candidate;
    private candidateSinceMs;
    private candidateLastMs;
    private lastReadMs;
    /** The held note value. The raw reading drops out for a frame now and then, so a short gap neither resets a value on its way in nor clears the shown one. */
    read: (hitLists: ReadonlyArray<readonly number[]>, periodMs: number | null, nowMs: number) => RollLevel | null;
    /**
     * `read`, at most every READ_EVERY_MS; between reads the held value. Safe to call every frame: the hits are only fetched when a read is due.
     */
    tick: (hits: () => ReadonlyArray<readonly number[]>, periodMs: number | null, nowMs: number) => RollLevel | null;
    /** What `read` last returned, for showing it without reading again. */
    current: () => RollLevel | null;
    reset: () => null;
}

type RiserModel = MlpModel;
/** The bundled riser model (riser-model.json); `RiserDetector` takes another as its second argument. */
declare const RISER_MODEL: RiserModel;
/** Every slot, with every input (riserFeatures): for replaying clips and songs offline and retraining (drum-eval.mts). */
type RiserSlot = {
    t: number;
    features: number[];
    probability: number;
};
/** The model's probability that the slot is inside a riser, from every input (riserFeatures). */
declare const riserProbability: (features: readonly number[], model?: RiserModel) => number;
/** Runs every frame beside the beat detector, on the raw band levels. */
declare class RiserDetector {
    private readonly onSlot?;
    private readonly model;
    private readonly sums;
    private frames;
    private slotStart;
    private readonly slots;
    private score;
    private lastT;
    private quietSlots;
    private readonly inputs;
    constructor(onSlot?: ((slot: RiserSlot) => void) | undefined, model?: RiserModel);
    push: (t: number, levels: readonly number[]) => void;
    /** The smoothed score, 0 to 1. */
    getScore: () => number;
    reset: () => void;
    private forgetBeforeGap;
    private closeSlot;
}

/** How many spectrum bands a tick keeps, log-spaced from SPECTRUM_LOW_HZ to SPECTRUM_HIGH_HZ. */
declare const SPECTRUM_BANDS = 40;

/**
 * Pools the analyser's byte frequency data (getByteFrequencyData: 0 to 255 over its decibel range) into SPECTRUM_BANDS bands, each the
 * mean of the bins whose centre falls in it. A band too narrow to hold a bin (the lowest ones, with 512-point FFT bins about 94 Hz wide)
 * takes the bin nearest its centre, so it repeats its neighbour rather than reading zero.
 */
declare class SpectrumReducer {
    private readonly from;
    private readonly to;
    private readonly out;
    constructor(sampleRate: number, binCount: number);
    /** The pooled bands. Not a copy: read it before the next call. */
    reduce: (bins: ArrayLike<number>) => Uint8Array;
}

type SweepModel = MlpModel;
/** The bundled sweep model (sweep-model.json); `SweepDetector` takes another as its second argument. */
declare const SWEEP_MODEL: SweepModel;
/** Every slot, with every input: for replaying clips and songs offline and retraining (sweep-eval.mts). */
type SweepSlot = {
    t: number;
    features: number[];
    probability: number;
};
/** The model's probability that a sweep is playing, from every input (sweepFeatures). */
declare const sweepProbability: (features: readonly number[], model?: SweepModel) => number;
/**
 * Reads the pooled spectrum (SpectrumReducer) every frame, or recorded 50 ms ticks (pushTick), and keeps the smoothed score. Frames are
 * pooled into 50 ms ticks the way the training recorder pools them (TickExtrasAccumulator: the mean of each band, rounded), so a recorded
 * session replays exactly.
 */
declare class SweepDetector {
    private readonly onSlot?;
    private readonly model;
    private readonly tickSums;
    private tickFrames;
    private tickStart;
    private readonly ticks;
    private ticksSinceSlot;
    private readonly steps;
    private score;
    private lastT;
    private quietSlots;
    private readonly inputs;
    constructor(onSlot?: ((slot: SweepSlot) => void) | undefined, model?: SweepModel);
    /** One frame's pooled spectrum (0 to 255 per band). */
    push: (t: number, bands: ArrayLike<number>) => void;
    /** One 50 ms tick's spectrum (0 to 255 per band), as the recorder keeps it. */
    pushTick: (t: number, bands: readonly number[]) => void;
    /** The smoothed score, 0 to 1. */
    getScore: () => number;
    reset: () => void;
    private forgetBeforeGap;
}

/**
 * The rhythm names the Beat HUD can show (precision on held-out tracks in tempo.md). Two-step is a breakbeat read with more confidence:
 * the readings that sure are nearly all drum and bass, whose kick plays 1 and the "and" of 3.
 */
type RhythmPattern = 'four on the floor' | 'breakbeat' | 'two-step';
/** What the rhythm namer reads: each onset band's own hits over the last few bars (ms, oldest first) and the tempo tracker's beat. */
type RhythmInput = {
    bandOnsets: ReadonlyArray<readonly number[]>;
    periodMs: number | null;
};
/** A reading: the likeliest pattern and how sure the model is of it (0 to 1). `pattern` is null below that name's threshold. */
type RhythmReading = {
    pattern: RhythmPattern | null;
    likeliest: 'four on the floor' | 'breakbeat' | 'half time' | null;
    confidence: number;
};
type RhythmOptions = {
    /** Confidence a name needs before it is shown: four on the floor for at least 90% precision on the tune half of every set, breakbeat for
     * about 80% (a choice for coverage), two-step (the breakbeat class read more surely) for 90%. */
    minConfidence: Record<RhythmPattern, number>;
    /** How far (ms) from exactly n beats later a second hit may land and still count as the pattern repeating. */
    partnerToleranceMs: number;
    /** The span the onsets are counted over (the window they were taken from). */
    windowMs: number;
};
declare const DEFAULT_RHYTHM_OPTIONS: RhythmOptions;
type RhythmModel = {
    classes: string[];
    features: string[];
    mean: number[];
    scale: number[];
    coef: number[][];
    intercept: number[];
};
/** The bundled rhythm model (rhythm-model.json); `readRhythm` and `RhythmLabeler` take another as an argument, with the same inputs (checkRhythmModel). */
declare const RHYTHM_MODEL: RhythmModel;
/**
 * Throws unless `model` fits the vector rhythmFeatures builds: the bundled model's inputs in its order, one mean, scale and weight per input,
 * and one weight row and intercept per class. Checked once per model, so RhythmLabeler's reading every 500 ms costs nothing.
 */
declare const checkRhythmModel: (model: RhythmModel) => void;
/**
 * The rhythm the drums make against the beat, from each onset band's own hits (not the merged beats, which mix kick and hats and drop
 * whatever lands within the Ignore Time), with a confidence. A model reads how often each band's hits repeat at the beat, its multiples and
 * the off-beat lags of a two-step: four on the floor when the kick repeats every beat, breakbeat for a broken kick (drum and bass, breaks),
 * two-step when that is read surely enough to be drum and bass's kick on 1 and the "and" of 3. Half time is a class the model knows but never shows: it could not be told from breaks at 90% precision. The tempo
 * itself is not a feature, so the name says what the drums do, not what the BPM suggests.
 */
declare const readRhythm: (input: RhythmInput, options?: Partial<RhythmOptions>, model?: RhythmModel) => RhythmReading;
/** The name alone, or null when no name is confident enough (a breakdown, silence, a rhythm the model does not know). */
declare const nameRhythm: (input: RhythmInput, options?: Partial<RhythmOptions>, model?: RhythmModel) => RhythmPattern | null;
/** The line the Beat HUD shows: the held pattern. */
type RhythmLabel = {
    pattern: RhythmPattern | null;
    confidence: number;
    text: string;
};
type RhythmHoldOptions = {
    /** How often (ms) the labeler takes a reading, however often it is asked. */
    stepMs: number;
    /** A name shows once it has been read this many readings in a row (2 s at 500 ms). */
    enterReadings: number;
    /** A shown name stays until this many readings in a row do not confirm it (3 s), so a fill or a dropped kick does not blank it. */
    leaveReadings: number;
};
declare const DEFAULT_RHYTHM_HOLD: RhythmHoldOptions;
/**
 * Holds the rhythm name so it does not flicker: a new name shows after it has been read confidently a few readings in a row, and a shown
 * name clears only after a few readings without it. Steps every `stepMs` however often it is read, so the main window and a popped-out
 * config window can both ask without speeding it up.
 */
declare class RhythmLabeler {
    private readonly model;
    private readonly hold;
    private readonly options;
    private shown;
    private candidate;
    private streak;
    private misses;
    private lastStepMs;
    private label;
    constructor(hold?: Partial<RhythmHoldOptions>, options?: Partial<RhythmOptions>, model?: RhythmModel);
    read: (input: RhythmInput, nowMs: number) => RhythmLabel;
    reset: () => void;
    private step;
}

type BiquadKind = 'lowpass' | 'highpass';
type BiquadCoefficients = {
    b0: number;
    b1: number;
    b2: number;
    a1: number;
    a2: number;
};
/**
 * The coefficients Web Audio's BiquadFilterNode uses for a lowpass or highpass (its spec formulas, Q given in dB), normalised by a0.
 * The frequency is capped just under Nyquist, as scripts/section-eval/levels.py does.
 */
declare const webAudioBiquad: (kind: BiquadKind, frequencyHz: number, sampleRate: number, qDb?: number) => BiquadCoefficients;
/** One biquad section, direct form I, in 64-bit floats. */
declare class Biquad {
    private readonly c;
    private x1;
    private x2;
    private y1;
    private y2;
    constructor(c: BiquadCoefficients);
    process: (x: number) => number;
}

/** The five onset band levels from PCM: each band two highpass and two lowpass stages, read as the RMS of its own window (levels.py's maths). */
declare class BandLevels {
    private readonly channels;
    constructor(sampleRate: number, bands?: readonly OnsetBandSpec[]);
    push: (samples: ArrayLike<number>) => void;
    read: () => number[];
}

/**
 * What an AnalyserNode reads from the newest `fftSize` samples: byte time-domain data (for the energy) and byte frequency data (Blackman
 * window, magnitude over fftSize, smoothed across reads, scaled from -100 to -30 dB onto 0..255).
 */
declare class SpectrumAnalyser {
    readonly fftSize: number;
    private readonly smoothing;
    readonly binCount: number;
    private readonly ring;
    private head;
    private readonly window;
    private readonly re;
    private readonly im;
    private readonly smoothed;
    private readonly bytes;
    constructor(fftSize?: number, smoothing?: number);
    push: (samples: ArrayLike<number>) => void;
    /** The i-th newest-window sample, oldest first. */
    private at;
    /** Mean distance of the byte time-domain data from its midpoint (128): what AudioAnalyser calls the energy. 0 for silence. */
    energy: () => number;
    /** The byte frequency data. Not a copy: read it before the next call. Call once per frame, the smoothing runs across calls. */
    read: () => Uint8Array;
}

type FrontEndOptions = {
    /** Also pool the 40-band spectrum for the sweep detector each read. Costs an FFT a frame. Default true. */
    spectrum?: boolean;
    /** The FFT size the spectrum and energy are read at (the app runs 512). */
    fftSize?: number;
    /** Analyser smoothing across reads (the app runs 0.2). */
    smoothing?: number;
};
type FrontEndReading = {
    /** The five onset band levels, RMS in percent of full scale. */
    levels: number[];
    /** Mean time-domain deviation (0 for silence). */
    energy: number;
    /** The 40 pooled spectrum bands, when `spectrum` is on. Not a copy: read it before the next call. */
    spectrum?: Uint8Array;
};
/** PCM in, one frame's reading out: pure TypeScript, so the same maths runs in the browser and in Node. Feed samples with `push`, then `read` once per frame. */
declare class FrontEnd {
    private readonly bands;
    private readonly analyser;
    private readonly reducer;
    constructor(sampleRate: number, { spectrum, fftSize, smoothing }?: FrontEndOptions);
    push: (samples: ArrayLike<number>) => void;
    /** `withSpectrum` overrides the constructor's `spectrum` for this read (a no-op when the front end was built without one). */
    read: (withSpectrum?: boolean) => FrontEndReading;
}

/** The analysers the driver pushes every frame into, one of each. The package keeps no instances of its own, so the caller holds the set. */
type Analysers = {
    beatMonitor: BeatMonitor;
    tempoTracker: TempoTracker;
    /** On `tempoTracker`, with the beat network for its phase. The driver pushes it each frame, right after the tracker. */
    beatGrid: BeatGrid;
    sectionTracker: SectionTracker;
    drumHits: DrumHits;
    riserDetector: RiserDetector;
    sweepDetector: SweepDetector;
    /** Resolves once the section model has loaded into `sectionTracker`; until then it idles (state `quiet`). Offline callers await it. */
    sectionModelReady: Promise<void>;
};
/** A fresh set wired the way the app runs it. `clock` is the beat monitor's, which defaults to `performance.now()`. */
declare const createAnalysers: (clock?: () => number) => Analysers;

/** One frame of input. Its time comes from the audio clock (the sample count over the sample rate, or the audio context's time), not from when a frame was drawn. */
type AudioFrame = {
    /** The frame's time in ms on the audio clock; the same clock for every frame of a run. */
    t: number;
    /** Ms since the previous frame (the first frame's own length). */
    deltaMs: number;
    /** The five onset band levels, RMS in percent of full scale. */
    levels: number[];
    /** Mean time-domain deviation, 0 for silence. Gates the analysers until the first sound and goes to the beat's energy. */
    energy: number;
    /** The 40 pooled spectrum bands, for the sweep detector. Only read while the riser and sweep are wanted (`AudioFeed.wantsSpectrum`). */
    spectrum?: ArrayLike<number>;
};
/** The settings the beat reads, taken each frame so a slider can change them live. */
type FeedSettings = {
    /** Threshold: higher asks for a bigger jump over the recent maximum. */
    sensitivity: number;
    /** Ms after a beat during which another can't fire. */
    ignoreMs: number;
    /** Which bands may set off a beat. */
    enabledBands: boolean[];
    /** Ms the beat value takes to fall from 1 to 0. */
    decayMs: number;
};
declare const DEFAULT_FEED_SETTINGS: FeedSettings;
type AudioFeedOptions = {
    /** The beat settings, read every frame. Default: DEFAULT_FEED_SETTINGS. */
    settings?: () => FeedSettings;
    /**
     * Whether anything is reading the riser and sweep scores right now. While it says no, the sweep's spectrum is not needed and both
     * detectors are skipped, and their histories restart when it says yes again so stale slots are not read as the music. Default: always.
     */
    readsRiserAndSweep?: () => boolean;
};
type FeedResult = {
    /** The onset detector's reading for this frame: the beat, per-band readings, the analysis beat. */
    onset: OnsetReading;
};
/**
 * The driver: pushes each audio frame into the analysers in a fixed order and owns the one definition of a beat (a drum onset, see
 * OnsetDetector). It reads no globals and no clock: settings are options, and every time comes in on the frame.
 */
declare class AudioFeed {
    private readonly analysers;
    private readonly options;
    private readonly onsetDetector;
    private heardSound;
    private ranRiserAndSweep;
    constructor(analysers: Analysers, options?: AudioFeedOptions);
    /** Whether the next frame should carry the pooled spectrum. */
    wantsSpectrum: () => boolean;
    /** True until the first frame with sound, e.g. while a browser audio context waits for a click. */
    isSilent: () => boolean;
    /** Run one frame through every analyser. */
    push: ({ t, deltaMs, levels, energy, spectrum }: AudioFrame) => FeedResult;
}

type AnalyzeOptions = AudioFeedOptions & {
    /** Frames a second (default 60, what the app runs and the models were trained at). */
    fps?: number;
};
/** Mono PCM in the range -1..1. */
type PcmInput = {
    pcm: Float32Array | Float64Array | readonly number[];
    sampleRate: number;
};
/** Band levels a frame (five each, RMS in percent of full scale), for example from scripts/section-eval/levels.py. Energy is taken as nonzero. */
type LevelsInput = {
    levels: readonly (readonly number[])[];
};
/** What the analysers said at the end of one frame. */
type FrameReading = {
    /** The frame's time in ms from the start of the audio. */
    t: number;
    levels: number[];
    /** True on the frame a beat fires. */
    beat: boolean;
    /** The band that set the beat off, or null. */
    beatBand: number | null;
    bpm: number | null;
    section: SongSection;
    /** Riser and sweep scores. */
    riser: number;
    sweep: number;
};
type Analysis = {
    frames: FrameReading[];
    /** The analysers after the last frame, for anything not in the per-frame reading (hit lists, the grid, the section history). */
    analysers: Analysers;
};
/**
 * Analyse a whole recording: PCM (through the front end) or band levels in, a reading per frame out. Frame f ends at sample
 * floor(f * sampleRate / fps), as levels.py cuts it, and its time is f / fps seconds on the audio clock.
 */
declare const analyze: (input: PcmInput | LevelsInput, options?: AnalyzeOptions) => Promise<Analysis>;

/** The capture hop: frames a second. It matches what the models were trained at, so the analysis needs no retrain. */
declare const CAPTURE_HZ = 60;
/** The name the processor is registered under, which AudioSource looks it up by. */
declare const PROCESSOR_NAME = "beatsense-capture";
/** What the main thread can tell the processor. */
type CaptureCommand = {
    type: 'spectrum';
    on: boolean;
};
/** One measured frame as the worklet makes it. Its time is the frame's index over the hop rate, i.e. the sample count, never a wall clock. */
type CaptureFrame = {
    /** 1-based: frame n ends at sample floor(n * sampleRate / CAPTURE_HZ). */
    index: number;
    levels: number[];
    energy: number;
    spectrum?: Uint8Array;
};
/** A frame as one Float64Array (index, energy, whether a spectrum follows, the levels, the spectrum), so it can move between threads as a transferable buffer. */
declare const packFrame: ({ index, levels, energy, spectrum }: CaptureFrame) => Float64Array;
declare const unpackFrame: (packed: Float64Array) => CaptureFrame;
/** The driver's input for a capture frame, on the audio clock (ms from the first sample). */
declare const toAudioFrame: ({ index, levels, energy, spectrum }: CaptureFrame, hz?: number) => AudioFrame;

/**
 * Runs the front end over the audio as it arrives (any block size, the worklet's 128-sample quanta in practice) and cuts it into frames
 * at a fixed hop: frame n ends at sample floor(n * sampleRate / hz). A quantum that straddles a frame end is split there. Frames are
 * keyed to the sample count, so the display's frame rate, a hidden tab or a busy main thread never change what is measured.
 */
declare class FrameEmitter {
    private readonly sampleRate;
    private readonly hz;
    private readonly frontEnd;
    private samples;
    private next;
    private wantsSpectrum;
    constructor(sampleRate: number, hz?: number);
    /** Whether frames carry the pooled spectrum (an FFT a frame). Turn it off while nothing reads the riser and sweep. */
    setSpectrum: (on: boolean) => void;
    private endOfFrame;
    /** Feed a block of mono samples; returns the frames that ended inside it, in order. */
    push: (block: ArrayLike<number>) => CaptureFrame[];
}

type AudioSourceOptions = {
    /** The audio context to measure in. Created by the caller, so this module touches no global when imported or constructed. */
    context: AudioContext;
    /** Where the bundled worklet processor (the package's `./worklet` entry) is served from. */
    workletUrl: string;
    /** Defaults to `navigator.mediaDevices.getUserMedia`. */
    getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
};
/**
 * The microphone's voice processing (auto gain, noise suppression, echo cancellation) pumps the level and flattens transients, which
 * makes beat detection erratic on music, so all three are off.
 */
declare const MIC_CONSTRAINTS: MediaTrackConstraints;
type FrameListener = (frame: CaptureFrame) => void;
/**
 * Captures audio into the measuring worklet. `start` loads the processor and builds its node; `connectMicrophone` opens the microphone
 * (or hand any node to `input`). Measured frames come out of `onFrame`, from the worklet's message port, so they keep arriving with
 * the tab hidden. `input` is the node to connect the audio into; it is already routed (muted) to the destination so the browser keeps
 * it running.
 */
declare class AudioSource {
    private readonly options;
    private node;
    private stream;
    private readonly listeners;
    private spectrum;
    constructor(options: AudioSourceOptions);
    get context(): AudioContext;
    /** The node to connect audio to. Throws before `start`. */
    get input(): AudioNode;
    start: () => Promise<void>;
    /**
     * Open the microphone and return its source node, for the caller to route (through a volume, an analyser) into `input`. Calling it
     * again (a denied microphone allowed later, a track the system ended) first stops the tracks it opened before, so only one is live.
     * `getUserMedia` is called before anything is awaited, so a call from a tap handler still counts as that tap.
     */
    connectMicrophone: () => Promise<MediaStreamAudioSourceNode>;
    /** Stop the microphone's tracks, if it is open. */
    stopMicrophone: () => void;
    onFrame: (listener: FrameListener) => (() => void);
    /** Whether frames carry the pooled spectrum (an FFT a frame): only while the riser and sweep are read. */
    setSpectrum: (on: boolean) => void;
    stop: () => void;
    private sendSpectrum;
}

/**
 * The detectors and the driver behind a frame-in, reading-out interface, so the same code runs in a Web Worker and, as the fallback,
 * on the main thread. Time is the frame's: the audio clock, never a wall clock, so the readings do not depend on where this runs.
 */
declare class AnalysisHost {
    readonly analysers: Analysers;
    private readonly feed;
    private settings;
    private spectrum;
    private now;
    constructor();
    setSettings: (settings: FeedSettings) => void;
    /** Whether the riser and sweep are read (and so the spectrum is wanted). */
    setSpectrum: (on: boolean) => void;
    push: (frame: CaptureFrame) => FrameReading;
}

/** Main thread to worker. `frame` carries a packed frame (see packFrame) whose buffer is transferred, not copied. */
type ToWorker = {
    type: 'frame';
    packed: Float64Array;
} | {
    type: 'settings';
    settings: FeedSettings;
} | {
    type: 'spectrum';
    on: boolean;
};
/** Worker to main thread: one reading per frame. */
type FromWorker = {
    type: 'reading';
    reading: FrameReading;
};
/** The two-way channel a Worker (or its global scope, seen from inside) gives. */
type PortLike<Out, In> = {
    postMessage: (message: Out, transfer?: Transferable[]) => void;
    onmessage: ((event: {
        data: In;
    }) => void) | null;
};

type ReadingListener = (reading: FrameReading) => void;
/** The same surface whether the analysis runs in a Web Worker or on this thread. */
type AnalysisClient = {
    mode: 'worker' | 'thread';
    push: (frame: CaptureFrame) => void;
    setSettings: (settings: FeedSettings) => void;
    setSpectrum: (on: boolean) => void;
    onReading: (listener: ReadingListener) => () => void;
    /** The analysers, when the analysis runs on this thread (null in a worker, which keeps its own). */
    host: AnalysisHost | null;
    terminate: () => void;
};
type WorkerLike = PortLike<ToWorker, FromWorker> & {
    terminate: () => void;
};
declare const createWorkerClient: (worker: WorkerLike) => AnalysisClient;
declare const createThreadClient: (host?: AnalysisHost) => AnalysisClient;
/** A worker client when `createWorker` gives one, else (no Worker support, or it throws, e.g. a blocked script) the in-thread fallback. */
declare const createAnalysisClient: (createWorker?: () => WorkerLike) => AnalysisClient;

/** Wire a host to a worker scope. Split from the global so it can be tested with a fake port. */
declare const serveAnalysis: (scope: PortLike<FromWorker, ToWorker>) => AnalysisHost;

type VisualMeterOptions = {
    sampleRate: number;
    /** Bins in the frequency bytes (an analyser node's `frequencyBinCount`). */
    binCount: number;
    /** Bands to split the usable spectrum into. Default 8. */
    bandCount?: number;
    /** How far back the energy average looks. Default 2000 ms. */
    averageMs?: number;
    /** Where the top band ends, so it holds music instead of the empty air above a microphone's range. Default 16000 Hz. */
    maxHz?: number;
};
/** What the visuals read each drawn frame. */
type VisualReading = {
    /** Mean distance of the time-domain bytes from their midpoint (128), 0 for silence, up to 128. */
    energy: number;
    /** The energy averaged over the last `averageMs`. */
    energyAverage: number;
    /** Mean frequency byte (0 to 255) in each band, bass first. Bands widen toward the treble. */
    bands: Float64Array;
};
/**
 * What the visualizers need from an analyser node's byte data, once per drawn frame: the energy, its recent average and the band levels.
 * Allocation free after construction: `read` returns the same object each time, overwritten in place.
 */
declare class VisualMeter {
    private readonly reading;
    private readonly edges;
    private readonly averageMs;
    private values;
    private spans;
    private head;
    private sum;
    private total;
    constructor({ sampleRate, binCount, bandCount, averageMs, maxHz }: VisualMeterOptions);
    read: (timeDomain: Uint8Array, frequency: Uint8Array, deltaMs: number) => VisualReading;
    /** Time-weighted mean of the recent energies: the newest frame always counts, older ones until they fall out of the window. */
    private average;
}

export { AnalysisHost, AudioFeed, AudioSource, BEAT_ACTIVE_LEVEL, BEAT_NET_MODEL, BandLevels, BeatGrid, BeatMonitor, Biquad, CAPTURE_HZ, DEFAULT_ENABLED_BANDS, DEFAULT_FEED_SETTINGS, DEFAULT_GRID_OPTIONS, DEFAULT_ONSET_OPTIONS, DEFAULT_PATTERN_OPTIONS, DEFAULT_RHYTHM_HOLD, DEFAULT_RHYTHM_OPTIONS, DEFAULT_TEMPO_OPTIONS, DRUM_CENTER_HZ, DRUM_HIT_MODEL, DRUM_KINDS, DRUM_SENSITIVITY, DrumHits, FrameEmitter, FrontEnd, MAX_BAND_WINDOW_SAMPLES, MIC_CONSTRAINTS, NO_BEAT, ONSET_BANDS, OnsetDetector, PROCESSOR_NAME, RHYTHM_MODEL, RISER_MODEL, RhythmLabeler, RiserDetector, RollReader, SPECTRUM_BANDS, SWEEP_MODEL, SectionTracker, SpectrumAnalyser, SpectrumReducer, SweepDetector, TempoTracker, VisualMeter, analyze, buildSectionLog, checkDrumModel, checkInputLayout, checkLength, checkMlpShape, checkRhythmModel, createAnalysers, createAnalysisClient, createThreadClient, createWorkerClient, defaultDrumThresholds, dense, estimateTempo, fit, forward, inputIndexes, isValidBandSelection, loadSectionModel, nameRhythm, packFrame, readRhythm, riserProbability, rollLevel, scoreProbability, serveAnalysis, sigmoid, standardize, sweepProbability, toAudioFrame, unpackFrame, webAudioBiquad };
export type { Analysers, Analysis, AnalysisClient, AnalyzeOptions, AudioFeedOptions, AudioFrame, AudioSourceOptions, BandReading, BandSample, BeatActivation, BeatGridOptions, BeatNetModel, BeatSample, BeatState, BeatTimeline, BiquadCoefficients, BiquadKind, CaptureCommand, CaptureFrame, DrumCandidate, DrumHitModel, DrumKind, FeedResult, FeedSettings, FrameListener, FrameReading, FromWorker, FrontEndOptions, FrontEndReading, GridState, Layer, LevelsInput, MlpModel, OnsetBandSpec, OnsetDetectorOptions, OnsetParams, OnsetReading, PatternOptions, PcmInput, PortLike, ReadingListener, RhythmHoldOptions, RhythmInput, RhythmLabel, RhythmModel, RhythmOptions, RhythmPattern, RhythmReading, RiserModel, RiserSlot, RollLevel, SectionLog, SectionModelData, SectionSample, SectionSlot, SectionState, SectionTick, SectionTuning, SongSection, SweepModel, SweepSlot, TempoEstimate, TempoPattern, TempoReading, TempoTrackerOptions, ToWorker, VisualMeterOptions, VisualReading, WorkerLike };
