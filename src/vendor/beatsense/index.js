// src/onset/onset-bands.ts
var ONSET_BANDS = [
  { label: "bass", lowHz: 40, highHz: 150, windowSamples: 2048 },
  { label: "lo", lowHz: 150, highHz: 500, windowSamples: 1024 },
  { label: "mid", lowHz: 500, highHz: 2e3, windowSamples: 1024 },
  { label: "hi", lowHz: 2e3, highHz: 6e3, windowSamples: 1024 },
  { label: "air", lowHz: 6e3, highHz: 16e3, windowSamples: 1024 }
];
var MAX_BAND_WINDOW_SAMPLES = Math.max(...ONSET_BANDS.map(({ windowSamples }) => windowSamples));
var DEFAULT_ENABLED_BANDS = [true, false, false, true, false];
var isValidBandSelection = (selection) => Array.isArray(selection) && selection.length === ONSET_BANDS.length && selection.every((value) => typeof value === "boolean");

// src/onset/beat.ts
var NO_BEAT = { fresh: false, active: false, value: 0, energy: 0 };
var BEAT_ACTIVE_LEVEL = 0.8;
var HISTORY_MS = 5e3;
var TEMPO_HISTORY_MS = 12e3;
var BAND_ONSET_GAP_MS = 100;
var BeatMonitor = class {
  /** `clock` is what the read-time trims (`getBeatTimes`, `getBandOnsets`) measure against, in the same ms as the samples' `t`. */
  constructor(clock = () => performance.now()) {
    this.clock = clock;
    this.samples = [];
    this.lastBeatTime = null;
    this.beatTimes = [];
    this.bandOnsets = [];
    this.listeners = /* @__PURE__ */ new Set();
    this.record = (sample) => {
      this.samples.push(sample);
      this.trim(this.samples, sample.t);
      this.recordBandOnsets(sample);
      if (sample.beatBand === null) return;
      this.lastBeatTime = sample.t;
      this.beatTimes.push(sample.t);
      this.beatTimes = this.beatTimes.filter((time) => sample.t - time <= TEMPO_HISTORY_MS);
      this.listeners.forEach((listener) => {
        try {
          listener();
        } catch {
          this.listeners.delete(listener);
        }
      });
    };
    /** Calls `listener` on the frame each beat is detected, so a consumer can react without polling every frame. Returns the unsubscribe. */
    this.subscribe = (listener) => {
      this.listeners.add(listener);
      return () => {
        this.listeners.delete(listener);
      };
    };
    // Not a copy: the HUDs read it every tick, and 5 seconds of frames is a lot to copy 20 times a second.
    this.getTimeline = () => ({ samples: this.samples });
    /** When the detector last fired, or null if it has not. A cheap read for anything that only needs to know a beat just landed; the timeline copies every sample. */
    this.getLastBeatTime = () => this.lastBeatTime;
    /** When each recent beat landed (the last few seconds' worth), oldest first, for reading a tempo from. */
    this.getBeatTimes = () => {
      const oldest = this.clock() - TEMPO_HISTORY_MS;
      return this.beatTimes.filter((time) => time >= oldest);
    };
    /** Each band's own onsets over the last few seconds (ms, oldest first), one list per band: what the kick, the snare and the hats are doing, which the merged beats cannot say. */
    this.getBandOnsets = () => {
      const oldest = this.clock() - TEMPO_HISTORY_MS;
      return this.bandOnsets.map((times) => times.filter((time) => time >= oldest));
    };
    this.recordBandOnsets = ({ t, bands }) => {
      bands.forEach(({ rising }, band) => {
        const times = this.bandOnsets[band] ?? (this.bandOnsets[band] = []);
        const last = times[times.length - 1];
        if (rising && (last === void 0 || t - last >= BAND_ONSET_GAP_MS)) times.push(t);
        const oldest = times[0];
        if (oldest !== void 0 && t - oldest > TEMPO_HISTORY_MS * 1.25) this.bandOnsets[band] = times.filter((time) => t - time <= TEMPO_HISTORY_MS);
      });
    };
    // Trim in batches so a per-frame push is not a per-frame array shift.
    this.trim = (items, now) => {
      const oldest = items[0];
      if (!oldest || now - oldest.t < HISTORY_MS * 1.25) return;
      const keepFrom = items.findIndex(({ t }) => now - t <= HISTORY_MS);
      if (keepFrom > 0) items.splice(0, keepFrom);
    };
  }
};

// src/onset/onset-detector.ts
var FAST_TAU_MS = 20;
var REFERENCE_WINDOW_MS = 150;
var REFERENCE_GUARD_MS = 40;
var BEAT_REFERENCE = { windowMs: REFERENCE_WINDOW_MS, guardMs: REFERENCE_GUARD_MS };
var DB_PER_SENSITIVITY = 1.5;
var MIN_THRESHOLD_DB = 0.5;
var MAX_THRESHOLD_DB = 9;
var LOUDNESS_RELEASE_TAU_MS = 2e4;
var MIN_LEVEL_OF_LOUDNESS = 0.25;
var SILENCE_LEVEL = 0.02;
var WARMUP_MS = 1e3;
var HISTORY_SLOTS = 64;
var REBAND_MS = 80;
var DEFAULT_ONSET_OPTIONS = { floorMarginDb: 6, floorQuantile: 0.2, floorRateDbPerS: 20, bassNeedsLoDb: 1 };
var COINCIDENCE_MS = 40;
var ANALYSIS_ONSET = { enabledBands: DEFAULT_ENABLED_BANDS, sensitivity: 2, ignoreMs: 250 };
var thresholdDbFor = (sensitivity) => Math.min(MAX_THRESHOLD_DB, Math.max(MIN_THRESHOLD_DB, sensitivity * DB_PER_SENSITIVITY));
var ANALYSIS_THRESHOLD_DB = thresholdDbFor(ANALYSIS_ONSET.sensitivity);
var follow = (current, target, dtMs, tauMs) => current + (target - current) * (1 - Math.exp(-dtMs / tauMs));
var toDb = (level) => 20 * Math.log10(Math.max(level, SILENCE_LEVEL / 10));
var fromDb = (db) => 10 ** (db / 20);
var BandTracker = class {
  constructor(options = DEFAULT_ONSET_OPTIONS, reference = BEAT_REFERENCE, minLevelOfLoudness = MIN_LEVEL_OF_LOUDNESS) {
    this.options = options;
    this.reference = reference;
    this.minLevelOfLoudness = minLevelOfLoudness;
    this.floorDb = null;
    this.fast = 0;
    this.loudness = 0;
    this.clockMs = 0;
    this.wasAbove = false;
    this.wasAboveAnalysis = false;
    // Ring buffer of recent levels in dB, for the max-filtered reference.
    this.times = new Float64Array(HISTORY_SLOTS);
    this.dbs = new Float64Array(HISTORY_SLOTS);
    this.head = 0;
    this.count = 0;
    /** The band's largest rise over its reference in the last COINCIDENCE_MS, in dB. */
    this.recentRiseDb = -Infinity;
    this.recentRiseAt = -Infinity;
    this.step = (level, dtMs, thresholdDb, noiseGate) => {
      this.clockMs += dtMs;
      this.fast = follow(this.fast, level, dtMs, FAST_TAU_MS);
      this.loudness = this.fast > this.loudness ? this.fast : follow(this.loudness, this.fast, dtMs, LOUDNESS_RELEASE_TAU_MS);
      const db = toDb(this.fast);
      let referenceDb = -Infinity;
      for (let n = 0; n < this.count; n++) {
        const slot = (this.head - 1 - n + HISTORY_SLOTS) % HISTORY_SLOTS;
        const age = this.clockMs - (this.times[slot] ?? 0);
        if (age > this.reference.windowMs) break;
        if (age >= this.reference.guardMs) referenceDb = Math.max(referenceDb, this.dbs[slot] ?? -Infinity);
      }
      this.times[this.head] = this.clockMs;
      this.dbs[this.head] = db;
      this.head = (this.head + 1) % HISTORY_SLOTS;
      this.count = Math.min(this.count + 1, HISTORY_SLOTS);
      const levelGate = this.minLevelOfLoudness * this.loudness;
      const hasReference = Number.isFinite(referenceDb);
      const { floorMarginDb, floorQuantile, floorRateDbPerS } = this.options;
      const step = floorRateDbPerS * dtMs / 1e3;
      this.floorDb = this.floorDb === null ? db : this.floorDb + (db > this.floorDb ? floorQuantile * step : -(1 - floorQuantile) * step);
      const overFloor = !noiseGate || floorMarginDb <= 0 || db - this.floorDb >= floorMarginDb;
      const loudEnough = hasReference && this.fast >= levelGate && this.fast >= SILENCE_LEVEL;
      const above = loudEnough && db - referenceDb > thresholdDb && overFloor;
      const risingEdge = above && !this.wasAbove;
      this.wasAbove = above;
      const aboveAnalysis = loudEnough && db - referenceDb > ANALYSIS_THRESHOLD_DB;
      const analysisEdge = aboveAnalysis && !this.wasAboveAnalysis;
      this.wasAboveAnalysis = aboveAnalysis;
      const rise = hasReference ? db - referenceDb : -Infinity;
      if (rise >= this.recentRiseDb || this.clockMs - this.recentRiseAt > COINCIDENCE_MS) {
        this.recentRiseDb = rise;
        this.recentRiseAt = this.clockMs;
      }
      const referenceLevel = hasReference ? fromDb(referenceDb + thresholdDb) : levelGate;
      return { risingEdge, analysisEdge, reading: { level: this.fast, loudness: this.loudness, trigger: Math.max(referenceLevel, levelGate), rising: risingEdge } };
    };
  }
};
var OnsetDetector = class {
  constructor(bandCount, options = {}) {
    this.clockMs = 0;
    this.lastBeatMs = -Infinity;
    this.lastAnalysisBeatMs = -Infinity;
    this.lastBeatBand = -1;
    this.beatEnergy = 0;
    this.update = (levels, deltaMs, fullBandEnergy, params) => {
      const dtMs = Math.max(deltaMs, 1);
      this.clockMs += dtMs;
      const thresholdDb = thresholdDbFor(params.sensitivity);
      const noiseGate = params.rhythm === false;
      const steps = this.trackers.map((tracker, i) => tracker.step(levels[i] ?? 0, dtMs, thresholdDb, noiseGate));
      const canFire = this.clockMs > WARMUP_MS && this.clockMs - this.lastBeatMs >= params.ignoreMs;
      const { bassNeedsLoDb } = this.options;
      const loRise = this.trackers[1]?.recentRiseDb ?? Infinity;
      const counts = (i) => !noiseGate || i !== 0 || bassNeedsLoDb <= 0 || loRise >= bassNeedsLoDb;
      const edgeBand = steps.findIndex(({ risingEdge }, i) => risingEdge && (params.enabledBands[i] ?? false) && counts(i));
      const fresh = canFire && edgeBand >= 0;
      let rebandTo = null;
      if (fresh) {
        this.lastBeatMs = this.clockMs;
        this.lastBeatBand = edgeBand;
        this.beatEnergy = fullBandEnergy;
      } else if (this.lastBeatBand > 0 && this.clockMs - this.lastBeatMs <= REBAND_MS) {
        const lower = steps.findIndex(({ risingEdge }, i) => i < this.lastBeatBand && risingEdge && (params.enabledBands[i] ?? false) && counts(i));
        if (lower >= 0) {
          this.lastBeatBand = lower;
          rebandTo = lower;
        }
      }
      const analysisBeat = this.clockMs > WARMUP_MS && this.clockMs - this.lastAnalysisBeatMs >= ANALYSIS_ONSET.ignoreMs && steps.some(({ analysisEdge }, i) => analysisEdge && ANALYSIS_ONSET.enabledBands[i]);
      if (analysisBeat) this.lastAnalysisBeatMs = this.clockMs;
      const value = Math.max(0, 1 - (this.clockMs - this.lastBeatMs) / params.decayMs);
      return {
        beat: { fresh, active: value > BEAT_ACTIVE_LEVEL, value, energy: this.beatEnergy },
        bands: steps.map(({ reading }) => reading),
        beatBand: fresh ? edgeBand : null,
        analysisBeat,
        rebandTo
      };
    };
    this.options = { ...DEFAULT_ONSET_OPTIONS, ...options };
    this.trackers = Array.from({ length: bandCount }, () => new BandTracker(this.options));
  }
};

// src/tempo/tempo.ts
var MIN_ONSETS = 6;
var MIN_BPM = 70;
var MAX_BPM = 180;
var TOLERANCE = 0.15;
var SEARCH_MIN_PERIOD_MS = 6e4 / 720;
var SEARCH_MAX_PERIOD_MS = 6e4 / 50;
var COARSE_STEP = 0.35;
var FINE_STEP = 0.03;
var MIN_COARSE_STEP_MS = 0.5;
var MIN_FINE_STEP_MS = 0.1;
var SAME_GRID_SCORE = 0.98;
var PEAK_CANDIDATE_SCORE = 0.9;
var DEFAULT_PATTERN_OPTIONS = {
  minAlignment: 0.75,
  onBeat: 0.15,
  shareOnBeat: 0.65,
  shareBeatsHit: 0.8,
  shareSameParity: 0.9,
  shareEvenGaps: 0.8,
  shareDembow: 0.6
};
var DEMBOW_STEPS = [2, 3, 3];
var STEP_TOLERANCE = 0.2;
var foldIntoRange = (bpm) => {
  if (bpm <= 0) return bpm;
  let folded = bpm;
  while (folded < MIN_BPM) folded *= 2;
  while (folded > MAX_BPM) folded /= 2;
  return folded;
};
var alignment = (onsets, periodMs) => {
  let cos = 0;
  let sin = 0;
  for (const time of onsets) {
    const angle = 2 * Math.PI * time / periodMs;
    cos += Math.cos(angle);
    sin += Math.sin(angle);
  }
  return Math.hypot(cos, sin) / onsets.length;
};
var peakWidth = (period, spanMs) => period * period / spanMs;
var sweep = (onsets, from, to, stepOf) => {
  const peaks = [];
  for (let period = from; period <= to; period += stepOf(period)) peaks.push({ period, score: alignment(onsets, period) });
  return peaks;
};
var highest = (peaks) => peaks.reduce((best, peak) => peak.score > best.score ? peak : best, { period: 0, score: -1 });
var bestPeriod = (onsets) => {
  const span = Math.max(onsets[onsets.length - 1] ?? 0, 1);
  const coarseStep = (period) => Math.max(MIN_COARSE_STEP_MS, COARSE_STEP * peakWidth(period, span));
  const fineStep = (period) => Math.max(MIN_FINE_STEP_MS, FINE_STEP * peakWidth(period, span));
  const coarse = sweep(onsets, SEARCH_MIN_PERIOD_MS, SEARCH_MAX_PERIOD_MS, coarseStep);
  const top = highest(coarse).score;
  const candidates = coarse.flatMap((peak, index) => {
    const before = coarse[index - 1]?.score ?? -1;
    const after = coarse[index + 1]?.score ?? -1;
    return peak.score >= top * PEAK_CANDIDATE_SCORE && peak.score >= before && peak.score >= after ? [{ ...peak, index }] : [];
  });
  const refined = candidates.map(({ period }) => {
    const reach = coarseStep(period);
    return highest(sweep(onsets, Math.max(SEARCH_MIN_PERIOD_MS, period - reach), Math.min(SEARCH_MAX_PERIOD_MS, period + reach), fineStep));
  });
  const best = highest(refined);
  return refined.reduce((longest, peak) => peak.score >= best.score * SAME_GRID_SCORE && peak.period > longest.period ? peak : longest, best);
};
var beatTurns = (onsets, period) => {
  let cos = 0;
  let sin = 0;
  for (const time of onsets) {
    cos += Math.cos(2 * Math.PI * time / period);
    sin += Math.sin(2 * Math.PI * time / period);
  }
  const phase = Math.atan2(sin, cos) / (2 * Math.PI);
  return onsets.map((time) => time / period - phase);
};
var shareOf = (values, matches) => values.length === 0 ? 0 : values.filter(matches).length / values.length;
var gapShare = (gaps, length, tolerance = TOLERANCE) => shareOf(gaps, (gap) => Math.abs(gap - length) <= length * tolerance);
var dembowShare = (gaps, eighth) => {
  const steps = gaps.map((gap) => Math.abs(gap - Math.round(gap / eighth) * eighth) <= eighth * STEP_TOLERANCE ? Math.round(gap / eighth) : 0);
  const runs = steps.slice(2).map((_, i) => [steps[i] ?? 0, steps[i + 1] ?? 0, steps[i + 2] ?? 0].sort((x, y) => x - y));
  return shareOf(runs, (run) => run.every((step, i) => step === DEMBOW_STEPS[i]));
};
var beatCoverage = (turns, onBeatTolerance) => {
  const slots = turns.map(Math.round);
  const onBeat = new Set(turns.flatMap((turn, i) => Math.abs(turn - (slots[i] ?? 0)) <= onBeatTolerance ? [slots[i] ?? 0] : []));
  const beats = Math.max(1, Math.max(...slots) - Math.min(...slots) + 1);
  const odd = [...onBeat].filter((slot) => Math.abs(slot % 2) === 1).length;
  const sameParity = onBeat.size === 0 ? 0 : Math.max(odd, onBeat.size - odd) / onBeat.size;
  return { hit: onBeat.size / beats, sameParity, hitBeats: onBeat.size, beats };
};
var namePattern = (onsets, period, options) => {
  const turns = beatTurns(onsets, period);
  const onBeat = shareOf(turns, (turn) => Math.abs(turn - Math.round(turn)) <= options.onBeat);
  const gaps = onsets.slice(1).map((time, i) => time - (onsets[i] ?? time)).filter((gap) => gap > 0);
  const coverage = beatCoverage(turns, options.onBeat);
  if (gapShare(gaps, period / 4) >= options.shareEvenGaps) return "sixteenths";
  if (gapShare(gaps, period / 2) >= options.shareEvenGaps) return "double time";
  if (onBeat >= options.shareOnBeat && coverage.hit >= options.shareBeatsHit) return "four on the floor";
  if (onBeat >= options.shareOnBeat && coverage.sameParity >= options.shareSameParity && coverage.hitBeats / Math.ceil(coverage.beats / 2) >= options.shareBeatsHit) {
    return "half time";
  }
  if (dembowShare(gaps, period / 2) >= options.shareDembow) return "dembow";
  return "syncopated";
};
var estimateTempo = (onsetTimesMs, patternOptions = {}) => {
  const options = { ...DEFAULT_PATTERN_OPTIONS, ...patternOptions };
  if (onsetTimesMs.length < MIN_ONSETS) return null;
  const first = onsetTimesMs[0] ?? 0;
  const onsets = onsetTimesMs.map((time) => time - first);
  const { period: gridPeriod, score } = bestPeriod(onsets);
  const bpm = foldIntoRange(6e4 / gridPeriod);
  const period = 6e4 / bpm;
  const gaps = onsets.slice(1).map((time, i) => time - (onsets[i] ?? time)).filter((gap) => gap > 0);
  if (gaps.length < MIN_ONSETS - 1) return null;
  const isNear = (gap, length) => Math.abs(gap - length) <= length * TOLERANCE;
  const steady = gaps.filter((gap) => isNear(gap, period) || isNear(gap, gridPeriod)).length;
  const pattern = score >= options.minAlignment ? namePattern(onsets, period, options) : null;
  return { bpm, pattern, consistency: steady / gaps.length, onsets: onsetTimesMs.length };
};

// src/tempo/tempo-tracker.ts
var DEFAULT_TEMPO_OPTIONS = {
  onsetTauMs: 20,
  windowMs: 12e3,
  readEveryMs: 500,
  memoryMs: 8e3,
  priorBpm: 145,
  priorOctaves: 0.5,
  bandWeights: [2, 1, 0.5, 0.5, 0.5],
  // Two and four beats, not three: crediting three made dotted patterns (three quarters of a beat) win. Four at 0.75 (BPM loop, stage 4).
  harmonics: [0.5, 0, 0.75],
  subdivision: 1.5,
  switchRatio: 1.15,
  switchReadings: 4,
  sameTempo: 0.03,
  follow: 0.3,
  minConfidence: 0.08,
  minStrength: 0.6,
  holdMs: 3e4,
  // A first tempo from 30% of the window and 3 readings: on GiantSteps it locks in a median 5.0 s instead of 11.5 s (0.75 and 6) with the
  // same accuracy and steadiness; anything faster (0.25 and 4, 0.2 and 3) showed tempos on white, pink and brown noise (noise.py).
  firstWindowShare: 0.3,
  firstLockReadings: 3
};
var BANDS = 5;
var GRID_MS = 10;
var MIN_BPM2 = 60;
var MAX_BPM2 = 200;
var MIN_LAG = Math.floor(6e4 / MAX_BPM2 / GRID_MS);
var MAX_LAG = Math.ceil(6e4 / MIN_BPM2 / GRID_MS);
var BAND_NORM_TAU_MS = 4e3;
var FLOOR_DB = -60;
var TRIM_SLACK_MS = 1e3;
var HARMONIC_LIMIT = 4;
var FIRST_LOCK_STRENGTH = 0.7;
var REFERENCE_SCORE_WEIGHT = 3.5;
var toDb2 = (level) => Math.max(FLOOR_DB, 20 * Math.log10(Math.max(level, 1e-6)));
var TempoTracker = class {
  constructor(options = {}) {
    this.times = [];
    this.strength = [];
    this.lastDb = new Float64Array(BANDS);
    this.bandMean = new Float64Array(BANDS).fill(1);
    this.lastT = null;
    this.startT = 0;
    this.nextRead = 0;
    this.running = new Float64Array(MAX_LAG + 1);
    this.runningReady = false;
    this.prior = new Float64Array(MAX_LAG + 1);
    this.shownLag = null;
    this.challengerLag = null;
    this.challengerReadings = 0;
    this.lastRhythm = -Infinity;
    this.rhythmReadings = 0;
    this.reading = null;
    this.acf = new Float64Array(MAX_LAG * HARMONIC_LIMIT + 1);
    /** Adds one frame: the five onset-band levels (% of full scale). The beat flag is not used; the tracker reads the levels itself. */
    this.push = (t, levels, _beat) => {
      const dt = this.lastT === null ? 0 : Math.max(1, t - this.lastT);
      const follow2 = 1 - Math.exp(-dt / this.options.onsetTauMs);
      let onset = 0;
      for (let b = 0; b < BANDS; b++) {
        const db = toDb2(levels[b] ?? 0);
        if (this.lastT === null) {
          this.lastDb[b] = db;
          this.startT = t;
          continue;
        }
        const rise = Math.max(0, db - this.lastDb[b]);
        this.lastDb[b] += (db - this.lastDb[b]) * follow2;
        this.bandMean[b] += (rise - this.bandMean[b]) * Math.max(1 - Math.exp(-dt / BAND_NORM_TAU_MS), dt / Math.max(dt, t - this.startT));
        onset += (this.options.bandWeights[b] ?? 1) * rise / Math.max(this.bandMean[b], 0.05) * (dt / GRID_MS);
      }
      this.lastT = t;
      this.times.push(t);
      this.strength.push(onset);
      if (this.times.length > 0 && this.times[0] < t - this.options.windowMs - TRIM_SLACK_MS * 2) {
        const keep = this.times.findIndex((time) => time >= t - this.options.windowMs - TRIM_SLACK_MS);
        this.times.splice(0, keep);
        this.strength.splice(0, keep);
      }
      if (t >= this.nextRead) {
        this.nextRead = t + this.options.readEveryMs;
        this.read(t);
      }
    };
    /** The tempo to show, or null when there is none (not enough rhythm yet, or none for a long while). */
    this.getBpm = () => this.reading?.bpm ?? null;
    this.getReading = () => this.reading;
    /** The beat period in ms the shown tempo stands for, or null. */
    this.getPeriodMs = () => this.reading ? 6e4 / this.reading.bpm : null;
    /** The onset strength of recent frames (when each frame was, and its strength), oldest first. Not copies: read them where they are called. */
    this.getOnsets = () => ({ times: this.times, strength: this.strength });
    this.read = (t) => {
      const { windowMs, memoryMs, readEveryMs, harmonics } = this.options;
      if (this.times.length < 2 || t - this.times[0] < windowMs * this.options.firstWindowShare) return;
      const n = this.grid.length;
      const start = t - n * GRID_MS;
      this.grid.fill(0);
      for (let k = 1; k < this.times.length; k++) {
        const from = Math.max(this.times[k - 1], start);
        const to = this.times[k];
        if (to <= from) continue;
        const density = this.strength[k] / (to - this.times[k - 1]);
        for (let bin = Math.floor((from - start) / GRID_MS); bin < n && start + bin * GRID_MS < to; bin++) {
          const overlap = Math.min(to, start + (bin + 1) * GRID_MS) - Math.max(from, start + bin * GRID_MS);
          if (bin >= 0 && overlap > 0) this.grid[bin] += density * overlap;
        }
      }
      const first = Math.max(0, Math.ceil((this.times[0] - start) / GRID_MS));
      const filled = n - first;
      let mean2 = 0;
      for (let i = first; i < n; i++) mean2 += this.grid[i] / filled;
      for (let i = first; i < n; i++) this.grid[i] -= mean2;
      const maxLag = Math.min(filled - 1, MAX_LAG * (harmonics.length + 1));
      const acf = this.acf;
      acf.fill(0);
      for (let lag = 0; lag <= maxLag; lag++) {
        let sum = 0;
        for (let i = first + lag; i < n; i++) sum += this.grid[i] * this.grid[i - lag];
        acf[lag] = sum / (filled - lag);
      }
      const hasOnsets = acf[0] > 1e-9;
      const zero = acf[0] || 1;
      const alpha = this.runningReady ? 1 - Math.exp(-readEveryMs / memoryMs) : 1;
      let total = 0;
      for (let lag = MIN_LAG; lag <= MAX_LAG; lag++) {
        let score = Math.max(0, acf[lag] / zero);
        harmonics.forEach((weight, h) => {
          const at = lag * (h + 2);
          if (at <= maxLag) score += weight * Math.max(0, acf[at] / zero);
        });
        if (this.options.subdivision > 0) score += this.options.subdivision * Math.max(0, acf[Math.round(lag / 2)] / zero);
        this.running[lag] += (score * this.scoreScale - this.running[lag]) * alpha;
        total += this.running[lag];
      }
      this.runningReady = true;
      this.decide(t, total / (MAX_LAG - MIN_LAG + 1), hasOnsets);
    };
    // The weighted peak of the running score, the hysteresis against the shown one, and the hold through a stretch with no rhythm.
    this.decide = (t, meanScore, hasOnsets) => {
      const { switchRatio, switchReadings, sameTempo, follow: follow2, minConfidence, minStrength, holdMs } = this.options;
      const weighted = (lag) => this.running[lag] * this.prior[lag];
      let best = MIN_LAG;
      for (let lag = MIN_LAG + 1; lag <= MAX_LAG; lag++) if (weighted(lag) > weighted(best)) best = lag;
      const confidence = meanScore > 0 ? Math.min(1, (this.running[best] - meanScore) / (this.running[best] + 1e-9)) : 0;
      if (!hasOnsets || confidence < minConfidence || this.running[best] < minStrength) {
        this.rhythmReadings = 0;
        if (t - this.lastRhythm > holdMs) {
          this.reading = null;
          this.shownLag = null;
        }
        return;
      }
      this.rhythmReadings = this.reading === null && this.running[best] < FIRST_LOCK_STRENGTH ? 0 : this.rhythmReadings + 1;
      if (this.reading === null && this.rhythmReadings < this.options.firstLockReadings) return;
      this.lastRhythm = t;
      const bpmOf = (lag) => 6e4 / (this.refine(lag) * GRID_MS);
      if (this.shownLag === null || this.reading === null) {
        this.shownLag = best;
        this.reading = { bpm: bpmOf(best), confidence, strength: this.running[best] };
        return;
      }
      const shownBpm = this.reading.bpm;
      const bestBpm = bpmOf(best);
      if (Math.abs(bestBpm - shownBpm) <= shownBpm * sameTempo) {
        this.shownLag = best;
        this.challengerReadings = 0;
        this.reading = { bpm: shownBpm + (bestBpm - shownBpm) * follow2, confidence, strength: this.running[best] };
        return;
      }
      const strongEnough = weighted(best) >= weighted(this.shownLag) * switchRatio;
      this.challengerReadings = strongEnough && this.challengerLag !== null && Math.abs(this.challengerLag - best) <= 1 ? this.challengerReadings + 1 : strongEnough ? 1 : 0;
      this.challengerLag = best;
      if (this.challengerReadings >= switchReadings) {
        this.shownLag = best;
        this.challengerReadings = 0;
        this.reading = { bpm: bestBpm, confidence, strength: this.running[best] };
      } else {
        this.reading = { bpm: shownBpm, confidence, strength: this.running[best] };
      }
    };
    // The peak's lag to a fraction of a grid step, from a parabola through it and its neighbours.
    this.refine = (lag) => {
      const a = this.running[lag - 1] ?? 0;
      const b = this.running[lag];
      const c = this.running[lag + 1] ?? 0;
      const denominator = a - 2 * b + c;
      if (lag <= MIN_LAG || lag >= MAX_LAG || denominator >= 0) return lag;
      return lag + Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / denominator));
    };
    this.options = { ...DEFAULT_TEMPO_OPTIONS, ...options };
    if (this.options.harmonics.length > HARMONIC_LIMIT - 1) throw new Error(`tempo tracker: at most ${HARMONIC_LIMIT - 1} harmonics`);
    this.grid = new Float64Array(Math.ceil(this.options.windowMs / GRID_MS));
    const { priorBpm, priorOctaves, harmonics, subdivision } = this.options;
    this.scoreScale = REFERENCE_SCORE_WEIGHT / (1 + harmonics.reduce((sum, weight) => sum + weight, 0) + subdivision);
    for (let lag = MIN_LAG; lag <= MAX_LAG; lag++) {
      const octaves = Math.log2(6e4 / (lag * GRID_MS) / priorBpm);
      this.prior[lag] = Math.exp(-0.5 * (octaves / priorOctaves) ** 2);
    }
  }
};

// src/grid/beat-net-model.json
var beat_net_model_default = { about: "beat-net.py: Raveform folds 0 to 4 (hand-marked) and GiantSteps and SSME (marked by Beat This!, kept where its tempo agrees), round two, step 1250", inputs: 15, hidden: 32, hopMs: 10, slowTauMs: 3e3, fastTauMs: 30, floorDb: -60, layers: [{ weight_ih: [-0.0314267, 0.463787, 0.0289562, -0.242858, 0.0994351, 0.078634, 0.0593943, 0.12319, -0.234067, 0.148467, 0.0228235, -0.260686, -0.150866, 0.0534043, -0.163603, -0.09896, 0.327319, 0.240342, -0.550859, 0.0181626, 0.178607, -0.12832, -86592e-7, 0.143329, -0.324475, 0.0732154, 0.194062, -0.355402, -0.0311348, -0.0208994, -0.107933, 0.261162, 0.0193892, 0.127902, -0.0622394, -0.210907, -0.186658, 0.128127, 177443e-8, 0.11754, -0.146816, -0.192321, -403713e-8, -0.233301, -0.145034, 0.0201594, 0.286666, 0.211471, -0.185139, 0.159083, 0.462591, 0.291697, 0.226993, 0.215849, 0.110742, 656139e-8, 0.233441, -0.0949606, -0.0352977, 0.0458669, -0.0351598, 0.261132, 0.173837, 0.0741876, 0.340092, 0.238568, 0.169782, 0.310411, 0.40018, 0.284566, -0.0578265, 0.187575, 0.187165, 0.194748, 0.450949, 0.0658919, 0.192925, 0.414914, 0.71445, 0.285765, 0.245775, 0.321817, 0.210845, -0.154729, 0.121778, -0.0407186, -0.02895, -0.0702267, 0.0623521, 0.09728, 0.20389, 0.0692205, 0.288559, 0.129009, -0.102759, -0.0624302, 0.492108, 0.180367, -0.214477, 0.240977, 0.172618, 0.0608281, 0.16218, -0.0196404, -0.156893, -0.0808457, 0.429404, 0.673551, -0.891573, 0.0995827, 0.427993, -0.227585, 0.0445284, 0.38851, 0.0406968, 0.302658, 0.0950787, 0.0113362, 0.283087, -0.0760149, -990069e-8, 0.277784, 0.0794358, -0.108459, -0.0212943, 0.0506472, -0.238657, 0.160784, 0.161524, -0.300062, 0.134636, 0.284478, -0.0815927, 0.151204, 0.317824, 0.05324, 0.304503, 0.164232, -0.0540062, 0.183361, 0.0192202, 0.0274472, 0.073021, -0.215653, -0.0292306, 0.0234316, 0.112844, 0.11527, -0.0128617, -0.17678, -0.37976, -0.136795, 0.252984, 0.240055, 0.144551, 0.157323, 0.287794, -0.0247798, 0.219341, 0.132547, -0.0128599, 0.0902187, -0.146792, -0.213983, -0.0455679, 0.117671, 0.154587, 0.389109, 0.0566725, 0.17761, 0.531691, -0.0281784, 0.270645, 0.490766, -0.380171, -0.0381642, 0.380894, -0.349791, 0.129707, 0.390039, 0.110999, 0.138408, 0.231698, -207962e-8, 0.113502, 0.038855, -0.242071, -0.10038, -0.237245, -0.0578425, 0.193442, 0.120025, -0.276788, 0.138521, -0.051892, -0.0456585, 0.100874, 0.0731633, -0.181253, 0.0435758, -0.104952, 0.0538099, -0.0605002, -0.152471, 0.0444565, 0.291268, -0.0403172, 0.227208, 0.133463, -0.0448682, -0.259398, 0.084137, -0.348449, -0.436058, 0.122309, -0.238397, -0.0394772, 0.378237, -0.0534696, -0.358995, -0.0620324, 0.0590121, -0.165726, -0.636088, -0.507567, 0.171791, 0.0980324, 282635e-8, -0.2236, -0.0969465, -0.143625, 0.0428515, 853821e-8, 0.209399, 0.290826, 0.102578, 0.309913, 0.248937, 0.519371, 0.50592, 0.519548, 0.239178, 0.153146, -0.0483615, 0.07528, 0.261473, 0.22932, -0.226506, -0.215848, 0.0339204, 0.0267066, -0.199502, 0.0715031, -0.0551738, -0.455619, -0.336757, -0.371592, 0.082023, 0.458374, -308697e-8, 0.173976, 0.317288, 0.0247773, 0.237753, 0.351643, -0.125151, 0.153881, 0.0782221, 0.088893, 0.327144, -0.0937048, 0.224885, -0.319988, -0.109826, -0.132003, -0.46444, 0.215872, 0.0785654, -0.0205263, 0.204499, 0.140508, -0.122597, 0.0245152, 0.192309, -0.0742322, 0.126028, -0.0229773, 0.175341, -0.131453, 0.0754032, 0.0365292, -0.112347, 0.131485, 0.0806695, -0.217771, -0.0781178, 0.297657, -0.259235, 0.264858, 0.310186, -0.186089, 0.121151, -0.096664, -0.334649, -0.0521043, -0.307664, -0.110734, 0.137656, 0.0865711, -0.127526, -0.260933, -0.111307, 0.188363, -0.0619481, -0.0965305, 0.303282, -0.136043, 0.264867, -0.0252397, 0.517207, 0.652098, 0.247636, 0.840062, 1.38381, 0.171745, 1.16143, 2.14074, -0.0540592, 0.760787, 2.25299, -0.0784773, 0.0131561, 0.333431, 0.221678, 0.276906, 0.488201, -0.0726972, 0.191429, 0.519002, 0.269051, 0.326072, 0.578304, 0.551951, 0.802661, 0.600428, 0.136529, 0.46761, 0.284574, -0.349092, 0.166532, -0.0902616, -0.164645, -0.0324155, 640835e-8, -0.0109978, 0.13915, -0.167435, 0.218852, 0.124835, 0.0331027, -0.179961, -0.202869, -0.185834, -0.191921, 0.0600141, 0.0899918, 0.0219325, -0.0751228, -0.199888, 0.012881, -0.116961, -537748e-8, -0.0643914, -0.104868, -0.322713, 0.158557, 0.0836424, 0.0242123, 0.183589, -0.0939694, 949829e-8, 0.15887, 0.111488, 0.107352, 0.590556, 0.467966, 0.189749, 0.572472, 0.268399, 0.216811, -335218e-8, -0.0386605, -0.2386, -0.16267, -0.351546, -0.392997, -0.0238394, -0.26098, -0.44387, 0.0704061, -0.215913, -0.109597, -0.198903, -0.20668, 858232e-8, -0.179603, 1.00225, 1.23364, -0.337638, 0.988207, 0.896444, -0.243711, 0.327351, -0.0772137, -0.11469, 0.162309, -0.40508, -0.0543343, 0.195389, -0.315879, 0.0295307, 0.252332, 0.585133, -0.252312, 0.38844, 0.596891, -0.0113148, 0.0987647, 0.25947, 0.128303, 0.162233, 0.35612, 0.15919, 0.0787013, -0.0703344, -0.0174613, 0.318665, 0.0634472, -0.0638913, -0.279402, -0.410768, -0.290305, -0.114247, -461039e-8, 0.0251562, 0.326647, -920257e-8, 0.355511, 0.370477, 0.013367, 0.447552, 0.142439, -0.147141, -0.2898, -129486e-8, -0.287087, -0.393236, 0.25025, -0.26929, -0.145558, -0.0143706, -0.0329178, 0.257273, 0.0754463, 0.0892867, -0.0438159, -0.300035, -0.392733, -0.35183, -0.243392, 0.258383, 0.119736, 0.083144, 0.0646102, 0.46728, 0.0723051, -0.138164, 0.510633, 0.316498, 0.312449, -0.0486331, -0.685474, -0.383623, 0.804631, 0.118157, 0.317403, 0.542789, 0.205847, 0.143249, 0.169897, 0.101873, 0.250889, 0.246961, 0.0843105, 0.488195, -0.183278, 0.0911252, 0.12343, 0.114993, 0.162574, -0.207731, -0.0569362, -0.105481, -0.0881165, 0.151653, -0.227441, -0.0932311, 0.0890775, -0.159506, -0.0777615, -0.178718, 0.0346119, 0.196848, -0.0744063, 0.0427391, 0.18966, -0.412006, 0.0327846, 0.151743, -0.0796068, 0.0342449, 0.0165368, 0.0961432, -0.0409242, 0.0441291, -0.0319079, 0.362247, 0.28109, 0.0322753, 0.0450983, 0.322144, 0.086138, -0.0910389, 0.056345, 0.0494702, 0.0794991, 0.202606, -0.0354564, -0.0316579, 0.237848, -0.163896, 0.134023, 0.160823, -0.186267, -0.328546, -0.357947, -0.204853, -0.159292, -0.131811, 0.265983, -0.0981148, -0.0963572, 0.179072, 0.0310749, 0.175739, 788779e-8, 0.273461, -0.197336, -0.159284, -0.269058, -0.600953, 0.0460896, -0.0310387, 0.225345, -0.138545, -0.0258729, -0.0190641, -0.300851, -0.10112, 0.0616615, 0.124183, 0.353128, 0.281429, 0.458167, 0.224734, -340226e-8, -0.171996, -0.393502, -0.306335, 0.384525, -0.0410219, -0.336838, -0.0234155, -0.0488523, -0.148088, -0.371464, -0.772735, -0.528103, 0.823889, 0.44029, 0.210509, 0.0701574, 0.0122235, 0.424063, 0.232003, 0.13767, 0.159271, 0.128233, 0.325663, 0.703799, -0.149374, -0.173761, -0.345161, 0.154755, -0.18632, 0.0301991, -0.126562, -0.149262, 0.162451, -0.0110771, 0.0941577, -0.0347498, 0.235856, 0.0161502, -0.0691561, 0.238086, 784224e-8, 0.164575, 0.488064, 0.0837873, 0.0284206, 0.336394, 0.0860267, -0.0907906, 0.167992, -0.330944, 0.0478754, 0.259601, -0.308962, -0.17437, 0.374157, 0.166709, -0.231627, -0.161482, 0.0729145, -0.148322, -0.134173, -0.159499, -0.255778, -0.15667, -0.236228, -0.144768, -0.165099, -0.167867, -0.29034, 0.107233, 0.0102112, 0.0284987, -0.235493, -0.102718, -0.0258961, -0.0950333, 0.380709, -0.139959, -0.09205, 0.0192689, -0.0845829, 0.299665, -0.0575872, -0.142536, -0.199677, -0.192189, 0.139417, 0.330413, 0.455896, 0.509005, 0.108402, 0.509826, 0.168996, 0.078172, -0.205495, 0.0954047, -0.0932648, -0.0750251, 0.101964, 0.0460049, -273186e-9, 0.443983, 0.276977, -0.0705753, 0.264181, -0.181654, -0.0880198, -0.0549092, 0.102933, -0.0878059, -270365e-8, 0.0863364, 0.018411, 0.0892681, 0.250339, -0.145483, 0.415343, 0.338976, -0.348401, -1.31976, -0.934162, -1.09873, -0.938162, -0.668488, -0.359752, -0.205745, -0.255296, 0.1425, -0.295652, -0.151398, -0.318966, -0.136236, 0.151524, -0.0147748, 0.131864, 0.087363, 0.0683097, 0.253908, 0.0195571, -0.0217547, 0.229483, -0.030948, 0.219299, 0.207551, 0.439438, 0.205923, 0.0984352, -0.262918, -0.501658, -0.263635, 0.221741, -0.418862, -0.0706934, 0.050315, -0.0985694, 916975e-8, 0.0692439, 0.0214544, -0.255058, -0.124659, -0.402891, -0.480371, 0.356161, -0.0326811, -0.200858, 0.517303, 0.517425, 0.183158, 0.374251, 0.381671, 0.252098, 55076e-7, 0.0778947, -742137e-9, -0.275225, 0.0943261, 0.493585, 0.25587, 0.0409184, 0.240827, -0.0209424, 0.235278, 0.155609, -0.0350404, 0.125869, 0.365068, -0.141851, 0.246446, 0.234588, -0.268457, 0.13809, 0.0402322, -0.0615125, 0.0696732, -0.0207608, -0.0881462, 0.231909, 0.129197, -911191e-10, -0.108565, 0.170463, -0.272097, 0.076713, -0.282065, 0.317166, 0.336357, -334168e-8, -0.0598105, -0.3485, -0.766844, -0.39239, -0.35702, -0.343179, -0.342518, -0.0464764, -0.213267, 0.297812, 0.147353, -0.27145, 0.496534, -0.200174, -0.137539, -0.0441582, -0.270243, -0.0283991, -0.513391, -0.304611, -0.633066, -0.301567, -0.275796, -0.0772576, -0.106272, -0.16216, -0.0729927, -0.191987, -0.0118759, -0.0806494, 0.115577, -449173e-8, -0.0685363, -0.086391, 0.266237, -0.05279, -0.0378488, -0.26065, -0.482288, -0.0660102, -0.716636, -0.590821, -0.173564, -0.0925476, 0.0346675, 0.400935, 0.0432487, 0.388339, 0.217343, 0.349593, 0.31356, 0.0798052, 0.305527, 0.427671, 0.220121, 0.0866144, 0.236972, -0.225563, 0.248023, 0.346934, -0.144395, 0.213926, 0.0221963, -0.10489, 0.195922, -0.0289697, -0.129524, -0.0349852, 0.10831, -0.114183, -0.109477, 0.0830313, -0.30546, -0.0244814, -0.111929, -0.053294, -0.324955, -0.22423, -0.0340098, -0.0980961, 0.0616545, -0.147783, -0.275892, -0.341335, -0.202127, -0.19873, -0.536787, -0.560275, 0.229356, 0.322159, -0.0867045, 0.21353, 0.347175, -0.455654, 0.149134, 0.123504, -0.148599, -0.573065, -0.410751, 0.0991265, -0.45375, -0.332515, 0.21529, 0.500606, 0.102738, -0.225325, -0.0374404, -0.355381, 0.101627, -0.0400974, 0.0603935, 0.020346, 0.0207497, -0.221122, 0.0648982, 0.0428842, 0.102001, -0.0187296, 0.0632216, 0.0206582, 0.0494013, -0.0831093, -0.33686, -0.262352, -0.23538, -0.15599, 0.018437, 0.0257397, -697729e-8, 0.1207, 0.0705978, 0.150491, -0.0251433, -0.182171, -0.0473327, 0.333305, 822659e-8, 0.332535, 0.025312, -0.0715914, 0.342865, 0.0793292, -0.324717, -0.0932537, -0.114988, -0.136612, -0.272936, 0.584118, -0.392003, -0.111594, 619158e-8, -0.0633446, -0.0809831, -0.0294685, -0.496533, -0.138843, -0.0869503, -0.18705, -0.169634, -0.0766435, -0.211015, -0.0431719, 0.751385, 0.0727059, -0.281352, -0.0400281, -0.373397, -1.12333, -0.798584, -0.548547, -0.812717, -0.828832, -0.551857, -0.292895, -0.459613, -0.117347, -0.162424, -0.0758552, -0.0565667, 0.0525231, 0.157278, -0.197624, -457537e-8, 0.190112, -0.321977, -0.099049, 0.0923006, -0.0886563, 0.0839818, 0.249461, 0.17632, 0.121657, 0.105023, -0.110311, 0.100328, -0.1217, 0.0282249, -0.0936888, -0.0761853, 0.0419596, -0.0585465, 27218e-7, -0.134441, -0.125528, -0.0654766, -0.132138, 0.0877158, -0.04097, 0.217339, 0.0693263, -0.282883, 0.0677225, -0.0603425, -0.193596, -0.0137704, 0.0214348, -0.0966954, -0.022109, -0.139089, -0.0438927, -0.0525822, 0.0701424, 0.0709307, 0.105558, -941711e-8, -0.113535, 0.0697449, 0.135508, -0.0728555, 0.0770354, -0.177513, -0.0642131, 0.113443, 0.123989, 0.058244, -0.0187131, 0.0316227, 0.0780266, 0.032714, 0.0400347, -0.380803, -0.0822616, -0.282796, -0.334877, 0.111854, -145663e-8, -0.0505094, 0.184606, 0.106339, -0.0488192, 0.127899, 0.222709, -0.0728767, -0.195338, -0.15574, -0.20173, 0.0406521, -0.409942, 0.0628415, -0.0303242, -0.0844199, 0.110778, 0.0162628, 0.190355, 0.192497, -0.106308, 0.357179, -0.222462, -0.0567429, 0.153338, 0.169865, -0.0239587, 0.17224, 0.0294516, 0.104528, 0.311045, -0.176761, -0.0666904, 0.266417, -0.0697692, 0.0729632, -0.0842331, -0.129148, -0.0638137, -0.211849, 0.261018, 567061e-8, -0.0803646, -0.0415714, 0.0977314, -0.0854077, 0.0792013, -0.241913, -0.126903, -0.0467729, 38954e-7, 0.0496656, 0.0462557, -0.318331, 0.0558372, -0.143185, -0.0338923, 699336e-8, 487441e-8, -0.0691388, -0.0825343, -0.147211, -0.0296022, 0.0886459, -0.0720178, 0.152528, -0.0613007, -0.0520295, -0.099772, -0.376877, 322149e-9, -0.198443, -0.218365, -0.11789, 0.0284984, 0.278831, -0.144929, 0.0938382, 0.0676197, -0.224174, 0.147105, 0.279619, 0.0207115, -0.335041, -0.318207, 0.214271, -0.0782351, -0.403652, 48525e-7, -0.101564, -0.198625, -0.114871, -0.0244688, -0.140236, 0.0600985, 0.0401583, -0.156917, 0.0607049, -0.0487739, -359402e-8, 0.0460222, -0.145169, -327981e-8, 0.0666564, 0.117293, 0.420471, -0.0756416, -0.063148, 0.230154, -0.0762476, 0.262178, 0.195521, 0.155266, 0.125498, -0.0175822, -0.016829, 0.0810766, -0.126922, 0.208347, -0.0876846, 0.21341, 0.0397289, 0.112774, -0.0851762, 0.120719, -0.070102, 0.112395, -0.120125, 0.0500906, 0.169964, -0.182896, 0.0705959, -0.240626, -0.175442, -0.156209, -0.0641858, 0.0272982, -0.115898, -0.129698, -0.151479, -0.107768, -0.244126, 0.255841, 0.0615048, -0.710823, -0.183707, -0.52571, -1.09163, -479179e-8, -0.29038, -0.941885, -0.247833, -0.38795, -0.953448, -0.107458, -0.695947, -1.19126, -0.185354, -0.1643, 0.032812, 0.0637753, -0.204204, -0.158505, 15158e-7, 0.0216544, 0.0306301, 0.0591929, -0.0485087, -0.0340221, -0.0569567, 0.118683, -0.236988, 0.0717093, 0.162571, 0.194841, -0.126075, -0.0921852, -0.146243, -0.016374, 0.132371, -0.0341746, -0.039654, -0.1371, -0.0983513, 0.182019, -0.239893, -0.12558, -0.212436, -0.198745, -0.0888198, 0.262625, -0.0670955, 0.168591, 0.353575, -0.115803, -0.0125648, 0.222656, 0.0623835, -0.120007, 262876e-8, 0.128614, 0.0480017, 0.209444, 0.268908, 0.129915, -0.022081, 0.207529, -0.0830935, 0.151003, 0.0705571, -0.20356, -0.0497726, -0.144264, -0.171854, 0.156469, -0.117735, -0.285508, -0.127394, -0.114563, -0.0400502, -0.0420097, -0.0214035, 0.206345, -0.0274675, 0.11745, -0.0792039, -0.0462824, 0.0679071, 0.311642, -0.290215, 0.221157, 0.47828, 933673e-8, 0.157858, 0.395887, 0.393022, 0.329306, 0.618515, 0.154679, 0.105646, 0.40153, 0.200326, -0.0428179, 0.329702, -0.0792855, -0.139994, 0.204663, -0.0734576, 0.102431, -0.454913, 0.093882, 0.0404818, -0.743252, 0.220953, 0.301211, -0.700059, 0.29814, 0.0369693, -0.918631, 0.18546, -0.294566, -1.42476, 0.228395, 0.0632247, -0.0900071, -0.117034, -0.107359, -0.19287, 0.0245664, -0.155125, -0.0916315, -0.126465, 0.117323, -0.198933, 0.029409, 0.312125, -0.034071, 0.151807, -0.115333, -0.0248402, 0.0389977, 0.0967308, 0.361792, -0.0275575, -0.0832489, -0.072537, 0.0575281, 0.0318942, -0.0903632, -0.0727143, 0.195727, 0.2498, -0.0991179, 0.102234, -0.0993655, -0.408727, -0.200468, -0.0950444, -0.158978, -0.0376422, -0.181974, -0.124471, -0.0102697, -0.257254, 0.0669848, 0.0717889, -0.201426, 0.0153868, 0.085365, 0.208609, 0.110928, 0.0878567, 0.134122, -631438e-8, -0.129451, 0.357241, -0.15117, -0.189191, 0.383832, -0.232784, -0.0380528, 0.529899, -0.151752, 0.0495169, 0.213179, 0.307294, 0.110679, 0.599522, -0.0288713, -0.0630388, 0.185565, 0.142459, 0.341518, 0.164653, 0.058571, 0.417036, 0.0254297, 0.0203079, 0.356366, 0.237057, -0.171509, 0.406238, 0.190979, 0.0803763, -0.105035, -0.129429, -0.0134663, 0.0376309, -0.266806, 0.0725084, 0.0934947, -0.233804, 0.174061, 0.0345002, 0.078547, -0.255831, 0.255402, 0.282131, -0.0823356, -716882e-8, -0.0894912, 0.0251573, 0.0161647, 0.101812, 0.029437, 0.200758, 0.0340784, -0.145697, -0.0182219, -0.158218, 0.124982, -0.0857401, -0.0479677, -0.165163, -0.288187, -0.0900303, 0.0102605, 0.0492088, 0.0121768, -0.231886, 0.11956, -0.169274, 0.326957, 0.0383568, -0.0435124, 0.166884, 0.293459, -0.313852, -0.102623, -0.102975, -0.511948, -0.041011, -873821e-8, -0.530935, 0.0616845, -0.0146347, -0.564418, -0.137135, -0.0750375, -0.475832, -0.339726, -0.324359, -0.866768, -0.0631743, 0.0250885, -0.738863, -0.127503, -0.281762, -0.858626, -0.269227, -0.64474, -0.954238], weight_hh: [-0.103043, -0.101085, -0.0594109, 0.0769236, -0.0557975, -0.529546, -0.0524885, -0.133065, -0.227485, -0.14366, 0.141012, 0.146797, 0.165427, -0.149201, -0.290752, -0.316758, -0.0935529, -0.148142, -0.0380025, 0.111801, -0.17702, -0.119987, -0.252794, -0.0949417, -0.044382, -0.157854, 0.078868, 0.243662, 0.29208, -0.144915, -0.0730221, -0.0318485, 0.310004, 0.0960884, -0.118423, 610707e-9, -0.202622, -0.473926, 0.166676, 0.088562, 0.067523, 0.271926, 450211e-8, -0.124866, 0.21104, 0.0251999, -0.121713, -0.348858, 0.126704, -0.121759, -0.0364059, 0.0712115, 0.357377, -0.255755, -0.330631, 0.226593, -0.113245, -0.0997695, 0.182054, -0.0852036, 0.178812, -0.282218, -0.108575, -0.10111, 0.0215227, -0.160447, -0.0305542, 0.518961, -22739e-7, 0.0557523, 221073e-8, -0.103436, -0.348808, -0.147067, -0.122546, -0.158455, -0.0470811, 734303e-8, 0.206431, -0.126163, -0.0107788, 0.0720086, -0.0594464, -0.0888114, 0.0756322, 0.278369, -0.179285, -0.0580611, 741557e-8, -0.127474, 0.141375, 521889e-8, 0.31242, -0.0642305, 0.0145287, 0.0802817, -0.0335316, -0.168925, 0.209293, 0.130605, 0.251246, -0.20992, -0.0577866, 0.104359, -0.104977, 0.029861, -0.185073, 311417e-8, -0.327033, 0.135026, -0.429096, 0.0808296, -0.0592693, 0.197967, -0.0738857, 0.236261, 622779e-8, -0.277056, -0.154239, -0.252265, 0.12533, -0.242013, -0.169878, 0.0108456, 0.401197, 0.0245085, -0.0466353, -0.22213, -0.24034, -0.102108, -0.045989, 0.097277, 0.265628, -0.0233838, -0.216602, -0.27712, -0.0550502, -0.23634, -0.0898734, 0.20417, -0.125489, 0.115456, -0.392444, 0.194529, -0.112797, 0.115632, -0.0421372, 0.239359, 0.10377, -0.202674, 0.159906, -0.116657, 0.0219063, -0.0166781, 0.114156, 0.190151, 0.0399101, 0.088149, 0.121916, -0.0182952, -0.201547, 0.124211, 0.136209, 851616e-8, 0.0348314, 0.085813, 567337e-8, 0.118388, 0.0286372, 278647e-8, -0.0375344, 0.112297, -0.222058, 0.207723, -0.326289, 0.320227, -0.057008, 0.158384, -0.102688, 0.115592, 0.17772, -0.401202, 0.12026, 0.0533459, 0.16879, 0.211631, 0.248456, 0.100915, 0.112686, 0.348426, -0.0350585, -0.222174, -0.160118, -0.237579, 0.0694589, 0.121581, 0.339965, 0.163536, -0.103224, -0.381509, 460478e-8, -0.469731, -0.29091, 0.0255336, -0.0731484, 0.217928, -0.270759, 0.270346, -0.272286, 0.0597795, 0.499532, 0.268841, -0.315988, -0.223958, 0.345459, -0.221656, 0.141299, -0.207351, -0.0356556, 0.363063, 0.110256, 0.158481, 0.147098, 0.251925, -0.291737, 0.0430453, 0.0168309, 0.192703, 0.223974, -0.212675, 988732e-8, 0.109911, -0.0232285, -0.116751, -0.197226, 703906e-8, -617084e-8, 0.141037, -0.581482, 0.206837, -0.276565, 0.151395, 0.117035, -0.016981, -0.261207, -0.381435, 0.190391, -0.0909311, 0.180863, 0.079785, 0.041144, 0.285747, 0.335313, 0.108661, 0.258031, 0.541295, 0.0836475, -307269e-8, -0.0607756, 0.127256, 0.164164, -0.0234417, -0.0405267, 0.13944, -0.164133, -0.129436, -0.245127, 0.0165041, -0.409965, 0.233565, -0.318934, -0.272555, -0.286574, 0.190296, -0.0134785, 0.233503, 0.461528, -0.276126, -0.103558, -0.205636, 0.188866, -0.128513, -0.0165042, 0.16034, 0.170722, 0.203902, 0.157164, -0.303518, -0.05949, -0.266969, 0.0958243, 0.409458, 0.1364, -0.286275, 0.0435999, -0.146871, -0.138804, -0.0356747, 0.0336124, 0.139938, -0.18234, 0.145726, 0.143802, -0.0675651, -0.135541, -0.0314618, 0.0233461, 270465e-8, -0.304528, -0.113201, -0.0801729, 0.139526, 0.1645, -0.280722, -0.179515, 0.0795397, 0.0594179, 0.0149816, -0.0476359, 0.0838971, 32313e-8, -240939e-8, -0.120921, -0.193087, 0.145381, -0.0744553, -568789e-8, 0.334863, 0.209923, -423798e-8, -0.0675387, -0.0996795, -0.105676, 0.0908539, -0.195492, 0.582862, -0.0634166, 0.226439, 0.0207284, 0.128492, 0.344354, 0.061328, 0.202639, -0.156298, 0.0957483, -0.0303961, 0.0811014, -0.314752, -0.219457, 0.241383, -860513e-9, 0.291702, 0.282405, 0.110639, -0.0238241, 0.0127657, -407867e-8, 0.0138189, 0.162703, 0.0909672, -671321e-8, 0.279283, -0.0181366, -0.0254281, -757649e-8, -0.0855624, -0.268257, -0.327906, 493207e-8, -0.0587909, -0.267398, 0.0208817, 0.412782, -0.0297937, 0.0137031, 0.288046, -0.0224415, 0.514739, 0.1415, -0.289993, -0.117839, -0.200671, -0.14551, -0.0807168, -0.254101, -0.113732, 0.0199206, 0.262904, -0.1881, -0.124337, -0.148832, -0.316794, -0.030336, -0.0699553, 0.0464364, -0.158646, 0.141294, 0.169021, -0.100697, 0.516232, -0.125017, -0.091389, -0.0230139, 901152e-8, -0.0503082, -0.175473, 0.417217, -0.0241059, 0.12557, -0.145815, 0.308393, -0.0427199, 0.182912, 0.056673, 0.219015, 0.191177, 0.0467224, -0.028363, 0.0607724, 0.414208, -0.0607257, -0.172843, 0.121736, 0.150527, -0.159207, -0.122053, -0.0935944, 0.111169, 713916e-8, 0.120323, 0.142112, 0.0973347, -0.230245, 0.0416757, 0.135723, -0.0121932, -0.101182, -0.137957, 0.11459, -0.112697, 0.221401, -0.343022, -0.156759, -0.0229682, 0.209374, -0.069306, 0.159034, -0.0801409, 0.0211483, -0.0488965, 0.0757623, -0.0598367, 0.203117, 0.372785, -0.223006, 0.436374, -0.118293, 0.0191665, -0.132197, 0.149676, -0.0437866, 0.122962, 0.246834, -0.147735, 0.182697, -545968e-8, -0.0439763, -478661e-8, -0.0954314, 0.296355, -0.473373, -0.181367, 0.131102, -0.0857162, -0.159186, -0.056289, -0.0878034, -0.0137596, -0.0551218, -0.0680227, -0.0986791, -0.409505, 0.22106, 0.432799, 0.240801, -0.0442359, -0.234999, 0.240668, -0.230524, 0.0227312, -0.406061, 0.0832323, -0.302706, 0.299353, 0.129246, -0.135236, -0.155117, 0.352006, -0.295626, 0.130467, -0.371669, -0.31175, -0.0908977, -0.238688, 0.292186, -0.359649, -0.160977, 0.22127, 0.363647, 0.22961, 0.0902967, -0.0905347, 0.278822, 890642e-8, -0.225694, 0.0211645, -0.0389398, -0.390155, 0.115753, 0.0820393, 0.19996, -0.0469246, -0.0859931, -0.0206698, -0.0189263, -0.213322, -0.409154, 0.0883343, -0.177781, -0.276758, -0.291538, -0.150942, 0.213618, 0.12401, 0.326645, 659152e-8, -0.0505711, 0.148021, 0.184342, -0.0340363, 0.0137106, -0.139801, -0.0203596, 0.0313502, 0.212157, -0.0407589, -555488e-8, -0.11461, -0.0573651, 0.363246, -0.0879672, 0.163994, 0.282224, 0.010344, -0.134703, -0.0319341, -0.0690647, 0.0123612, -0.193309, 0.683934, -413581e-8, 0.0917897, -0.0830839, -226786e-8, 0.368421, 0.127162, 0.571206, 0.0422861, -0.202405, 135246e-8, 0.274448, -0.0547926, -0.0808154, 0.166273, 0.156196, 0.0775255, -0.0695216, -0.317887, 0.239182, 0.213808, 0.161339, -0.189691, -0.390898, 0.0644061, -0.416886, 0.236264, -0.310771, 0.279005, -0.42345, 0.287832, 0.163135, 0.0794407, -0.413164, 0.440833, -0.0781633, 0.470274, -0.0130148, -0.439643, -247851e-9, -0.222479, 0.263464, -0.198172, -0.337508, 0.242383, 0.401989, 0.369068, 0.0570679, -0.35849, 0.0121564, -0.10912, -0.108592, 0.107695, 0.0394942, -0.026402, -0.0423203, 0.0248952, 0.146074, 0.287809, -0.139906, 0.0827043, 0.0653143, 0.0298141, -0.245685, 0.0854813, 0.0539377, 0.196593, -0.255468, -0.0468893, -0.0575028, -0.294766, 0.0315599, 0.120021, -0.123084, 0.293904, 0.133412, -0.211819, 0.0296991, -0.102443, -0.115904, -0.153784, -0.390505, -0.300579, 0.0943419, 0.292419, 0.172282, -0.0984995, -0.297099, -0.0329024, -0.0432118, -0.0724892, -0.311706, 0.0251677, -0.0766835, 0.100946, -0.0999488, 0.406018, -0.0343851, 0.343568, 0.0152568, 0.301945, -0.404148, -0.0574437, 0.0814317, -0.4467, 0.654251, 0.21492, -0.358433, 0.0447311, 0.413863, 0.535849, -0.0967215, -0.12021, -0.077578, 0.285623, -0.0621192, -0.423647, -0.260661, 0.0577709, 0.25562, 0.0913962, 0.324283, 0.315689, -0.106433, -0.245286, 0.0215409, -0.0947076, 0.0630462, 0.206217, 0.297599, -0.126944, -0.370478, -0.100487, -0.401288, -0.0309506, -0.233494, 0.0549343, 0.228736, -0.406946, 0.173282, -0.108187, -0.115006, 0.130798, -177205e-8, 0.0978104, -0.201232, -0.113103, 0.110776, 0.010366, -0.0722542, 0.18703, 0.0546595, 0.325434, 0.0180567, -0.0666767, -0.201652, 0.0341919, -0.171082, 0.0459019, -0.245242, -0.220203, -763833e-8, 0.157282, -0.0456325, 0.222082, -0.0305972, -0.321107, -0.0362429, -0.0815247, 0.0468778, 0.0301445, -0.178487, -0.0363088, 0.316503, 0.206844, 0.0279677, -0.184325, -0.0265564, -0.209741, 0.0585304, 0.246365, 0.17546, -0.258783, -953714e-8, -0.280971, -0.316532, 0.0844269, -0.108595, 0.146252, -0.0545299, 0.0389355, -0.125833, 0.018552, -0.254115, -0.0340227, 0.114874, 0.163019, -0.180964, -0.213018, -0.0537692, -0.169487, 0.229814, -0.36925, 0.0275384, 0.260031, 0.0438316, 0.248434, -0.170097, 0.110552, -0.241345, -0.306302, 0.159519, 0.139825, 0.264156, -0.200308, 0.016552, -0.14993, 0.0267898, -0.180304, -0.177877, -0.032906, 0.0364051, 0.0479353, -0.10687, 0.216972, -0.148559, -0.0986469, 0.264665, -0.0490308, -0.0790542, -0.0470043, 0.168819, -0.222956, 0.276566, -0.165295, -0.298811, 0.310563, 0.420867, 0.267813, 0.195784, 0.365859, -0.0601389, -0.0850581, -0.271799, -0.404368, -0.132057, 0.0511779, 864812e-8, 0.0750863, 0.236862, -0.160272, 0.0148472, 0.0794037, 0.128873, 0.142199, -0.19048, 0.270017, 0.0362156, 0.0193008, -0.0108554, 0.0965085, -0.0993251, 0.145022, 0.756746, 0.0227942, 0.0736559, -0.294177, 0.395525, 0.185137, -0.038024, -0.0174339, 0.266, -0.154558, 0.162987, 0.0296728, 0.0602251, 0.0985157, -0.0193696, 0.310412, 0.0174832, 0.233378, -0.0799894, -0.056232, -0.0972761, -0.0381331, -402325e-8, -0.0280069, 0.274114, 0.0371482, -0.0757334, 0.0766378, 0.0724002, -0.0458612, 0.0476666, 0.282671, -0.114801, -0.122855, 0.0802695, -0.140085, 0.0131056, -0.285243, -0.0643466, -0.163968, 0.144279, 0.77198, -0.508973, -0.229455, 0.210614, -0.130461, 0.226071, -0.133723, -0.0174084, 0.0898536, -0.118037, 0.12103, -0.229925, -0.0225552, -0.160663, 0.175621, -0.684131, 0.10893, -0.185754, 0.233063, 0.182652, 0.141654, -0.0323452, -0.24841, 0.174974, -473241e-8, 0.156609, 0.083314, 0.102125, 0.0821925, 0.0416396, 0.166449, 0.108836, -0.284542, -0.0326084, 0.0835985, 0.0582521, -0.0694891, 0.0817217, -0.205153, -0.0818454, 0.23671, -793399e-8, 0.101871, -0.204692, -394195e-8, -0.0354956, 991156e-8, -0.475201, 0.152099, -0.0545352, -0.0975655, 0.0504922, 0.0543604, 0.103343, -0.14866, 0.0212945, 0.0147436, 0.0831145, -0.0779271, 0.136181, -0.0865611, 0.0911501, 0.163008, -0.0701585, -0.112591, 0.0253428, -0.0516392, -0.142563, 0.0259496, 0.179729, -0.236626, -0.0933663, 0.171837, 0.0759041, -0.241248, 0.138874, 0.129748, 0.113819, 0.124918, -0.26917, 0.101126, -669008e-8, -0.0296181, 0.156025, -0.11391, -0.259751, 0.0496599, 0.277911, -0.137239, -0.0682198, 0.0271273, 0.0246402, 0.0104824, 0.271643, 0.208151, 844096e-8, -0.230287, 0.0618448, -0.0937077, -0.0234991, 0.256892, 0.0989151, 0.0237847, -0.182843, 0.109584, 0.120595, 0.0287747, -0.416502, 0.301863, -0.185011, 0.030248, -0.204255, 0.258693, -0.163847, 0.0247254, -549605e-8, 0.229636, 0.0210805, -0.491728, 0.213468, -0.038185, 0.220606, 0.0357197, 0.0658856, -0.220771, 0.0271407, 0.238976, -0.0719848, -0.216833, -0.11731, 0.130337, 0.157587, -0.051289, 0.169081, 0.100023, -0.0615213, 0.0890972, 0.196162, 0.163297, -674216e-8, -0.192772, -0.18763, 0.164464, 0.0357273, 0.0537325, -0.134359, -0.0308742, 375238e-8, 0.0486669, -0.375308, 0.192047, 0.246133, -0.0574586, -0.0756845, -0.347671, 0.0779027, -0.0222691, -657737e-8, 0.122601, 0.0440552, -0.02327, -0.0326012, -0.151948, 0.0786165, 0.117188, 0.06716, 0.398172, -0.0559762, -0.550137, -0.347768, -0.0114971, 0.0819844, 0.088729, 0.0965538, -0.0641641, -0.244077, 0.210851, -0.132724, 0.203535, -0.161966, 0.0995186, -0.17502, -0.402938, 0.240836, -0.126558, -0.121181, 0.0517673, -0.156262, 0.0417701, 0.131525, 0.329535, -0.238021, -0.42821, 0.185591, -0.106316, 0.120001, 0.348573, 0.312557, 0.335549, -0.391368, 0.236382, -0.38066, -0.186256, -0.365992, 0.552663, -0.27244, 0.313573, -0.0295596, -0.0739039, -0.133091, 0.257701, 33049e-8, 0.197931, -0.0472447, -0.251321, -0.252727, -0.17718, 0.101827, 0.0520465, -0.156454, 0.0420624, 0.22347, -0.198481, 0.289452, -0.322201, -0.0884272, 0.0605226, 0.224966, -0.373953, 0.0814555, 0.410533, -430371e-8, -975679e-8, 0.233631, 0.371011, -0.0177066, -0.0498902, -0.172719, -0.0306322, -0.0557181, 0.08525, 794183e-8, -0.0951161, -12573e-9, 0.112419, -0.444262, -0.151111, -0.0735426, -0.0542556, 0.140987, 0.207279, -0.0289494, -0.303977, -0.351959, 0.166242, -0.202601, -0.0723608, -0.0993433, -0.33238, 0.290955, 0.223773, 0.151282, 0.172851, -0.310141, -207131e-8, -0.258164, -0.112419, -0.0935227, 0.331103, 0.0411785, 0.218815, 0.149525, -0.193316, -0.265025, 0.129339, 0.288917, 0.112645, -0.266851, -0.138197, -0.446895, -0.0147854, 0.0685216, 0.207633, 0.106821, 0.226551, 0.0117143, 0.113989, 0.175443, -0.0410814, -0.166266, 0.0210368, -0.404462, -0.390936, 0.118888, 0.577248, 0.187372, 0.602792, 0.505598, -0.101586, 0.0931998, -0.237228, -322383e-8, 0.0594164, -0.0835572, -0.201123, -0.0901016, -0.212058, 0.0186013, 0.103277, -0.134772, 0.26623, -0.159787, -369734e-8, -0.289691, -0.0869494, 0.37084, -0.404607, -0.46441, 106721e-8, 0.106954, -0.246319, -0.206448, -0.362239, 0.306837, 0.111934, 0.0955565, -0.358772, -0.232719, -0.300989, -0.525184, -0.0771726, -0.1209, 0.243814, -0.173587, 0.261711, 0.561033, -618191e-10, -0.164099, 0.0418981, 0.246117, 0.093053, -0.307802, 0.30169, 0.104968, -0.0761889, 0.345786, -0.133458, -0.304981, 0.228003, 0.292497, -0.0717852, 0.303443, 0.337572, 0.135602, 0.114647, -0.0928565, 49115e-7, -0.456547, -0.132182, 0.265492, 0.410173, 0.389353, 0.0125413, -0.0116927, -0.171361, -630609e-8, 0.47713, -0.253467, 0.291767, 0.0286113, -0.0460932, 0.0262263, -0.0793164, 0.277687, -0.0484559, 0.25749, 0.322944, -0.603663, 0.303701, 0.306735, 0.162826, -0.290525, 0.258268, -0.297303, -0.276852, -0.0898214, -0.246291, 0.328181, -0.108931, 0.170417, 0.420132, -0.152314, -0.103589, -0.048523, -0.0430928, -0.0615483, 0.345685, -0.101386, 0.128652, 0.0334736, -0.122428, -0.103458, 0.23322, -0.125483, 0.356447, 626279e-8, -0.318412, -0.344711, -0.299374, 0.0538663, 0.152946, -0.557539, -0.283608, -0.056614, 0.0808961, -0.178669, -0.59502, -0.188395, -0.0110965, 0.0924579, 0.217256, 0.123125, 0.444837, -0.259902, -0.32948, -0.357817, -0.0362298, -0.0750257, 232758e-8, 0.119627, 0.141511, 0.0282678, -0.52326, -0.0871458, -0.189439, 0.287805, 0.15672, -0.277118, 18166e-7, 0.169615, -0.296787, 0.297067, -0.467573, -0.0995075, -0.104329, 0.139027, 0.167179, 0.281426, -0.0258475, 0.190567, 834907e-8, -0.142115, 0.251824, -0.124367, 0.0899199, -0.143929, -287779e-8, 0.0475108, -0.344178, 0.271648, -0.229793, 0.124566, -0.074735, 0.180656, 0.103412, 0.0762112, -0.0522189, 0.0967786, -0.0239303, -0.217672, 0.124808, -264478e-8, 0.0957151, 0.0818549, -0.0994445, 0.105246, 0.0290504, -0.244867, 0.0905307, 0.0139688, 0.109289, -0.356848, -0.14413, -0.0663603, 0.236082, -0.0600645, -0.148261, 0.0992804, -0.311914, -0.132779, -0.378284, -0.022697, 0.120812, -0.183364, 0.119068, -0.179713, -0.0139273, -0.0675511, -0.472315, 0.12275, 0.0192914, -0.0212725, 0.193923, 0.348269, -0.263768, 0.0822934, -0.0572016, 599187e-8, 0.0735177, -0.0385235, 0.343989, 797615e-8, -0.0274147, -0.124838, 0.0534676, -0.197196, -0.249438, -0.12253, 0.399352, 0.129273, 0.457398, 0.239906, -0.137754, 0.179527, -0.0794184, 0.113644, 0.0719128, -0.233568, -0.390717, 0.212659, -0.0699381, 0.316026, -0.029605, 0.453693, 0.559212, 0.20997, 0.30677, -0.0762827, -0.336277, 0.136903, -0.179454, -0.355929, -0.552846, 0.0289696, -0.276529, -0.286916, -0.234543, 0.132546, 522773e-8, 0.0824894, 0.0276996, -0.211688, 0.017843, -0.0338107, -0.14307, -0.0269312, 0.280082, -0.190015, 0.283187, -0.038414, 0.272985, 0.0418006, 0.105732, 0.279562, -0.0156334, -0.61449, -0.355652, -0.0247728, -0.447777, 0.213843, 0.195009, -0.261452, -0.0620055, -0.0306986, 0.291861, -0.0722568, 0.186198, 0.044562, -0.0100994, 0.216072, -0.123871, 0.137822, 0.289533, -0.24977, 0.17295, 0.222399, -0.165787, 0.0604818, 0.177274, -0.0662202, 0.24675, 0.0154077, 0.380612, 0.13956, 0.0724815, 0.326224, 0.101969, -0.2283, -0.0404454, 0.157576, -0.221727, 0.14432, 0.0663915, -0.0310145, -0.237686, -0.230937, 0.251489, 0.131804, -0.200487, 0.201604, 0.0812775, -0.277457, 0.21798, -0.485673, -0.0754619, 0.184088, 0.13874, 0.255807, -0.274706, 0.563511, -0.280754, 0.106623, -0.434346, -0.82711, -0.0912996, 0.217441, -0.401695, 0.335628, -0.180635, 0.706913, -0.219871, 0.428636, 0.482729, -0.421042, 0.730792, 0.877944, 0.143866, -0.251269, 0.104227, 0.121718, -0.517207, -0.0324114, -0.279629, 0.299995, 0.310814, 0.0190702, 0.129699, -0.202652, -0.240918, -0.163812, -0.125574, 0.134463, 0.199401, -0.0675554, 0.020915, 0.445771, -0.163964, 0.0102466, 0.0119563, 0.138658, -0.103097, -0.182103, 0.0991358, 0.300714, -0.110214, 0.256994, -0.0811366, -0.143118, 0.2202, -0.0787451, 0.130891, 0.151687, 0.301014, 0.243828, -0.203568, 0.169162, 0.371381, 0.255877, -0.115057, -0.187756, -0.211885, -0.519179, -0.0371729, -0.113594, 549617e-8, 0.0517707, 0.246003, 0.695228, -0.153995, -0.155087, -0.0497533, 0.273809, -0.0684412, -0.0355452, 0.264241, -0.129002, -0.211077, 0.0538994, -0.267042, -0.0962508, 0.340027, 0.218966, -0.175523, 0.154114, -0.0746889, 0.0385733, -0.0914799, 0.17312, -0.364309, 0.0573845, 0.357031, -0.244711, 0.302116, 0.315222, -0.198959, -0.0218362, 0.215923, -0.117929, 0.226903, -0.414214, -0.0281367, 0.0258392, -0.017001, 0.353539, 0.0792091, -0.123533, -0.10937, 0.0760568, -0.264088, 0.179658, 0.204338, -0.0262514, -0.119473, -0.180591, 0.127641, -0.0541205, -0.127894, -0.0572188, 0.0754968, -0.11087, -0.21929, -0.157464, -0.0255564, 0.178911, 0.206698, 0.0672537, -0.0998103, 0.235533, 0.0151932, 0.105135, 0.0278925, 0.100501, -0.0843921, 0.168985, -0.0617053, 0.274673, -0.0137316, 0.0303685, -0.0514299, 0.26671, 0.0965166, -0.323131, 0.444337, 0.183342, -0.185846, -0.159791, 0.136091, 0.0129512, 0.0527795, 0.483489, 0.104331, -0.172503, -0.274921, 0.132258, 0.092277, 0.0820932, 0.464356, -0.114342, 0.310008, -0.0105994, 0.239576, -0.0592382, -0.174122, 0.114464, -0.552703, -0.0995991, 0.189492, -0.466555, 0.278081, 0.455921, -0.0625515, -0.473907, 0.606626, -0.321716, 0.221979, 0.0583988, -0.103574, -0.407368, -0.265798, -0.0944577, -0.403708, -0.088566, 0.154701, -0.409575, 0.035159, -0.198779, 0.400187, 0.14455, -0.0804499, 0.182638, -0.384466, 0.190164, -0.291485, 0.0900476, -0.0497777, -0.546335, -0.154834, 0.280785, -0.284557, 0.387938, -0.3104, 0.815958, 0.32158, 1.00859, 0.022696, -0.456394, 0.211675, 0.786788, 0.153073, -0.0634592, -0.42652, 0.48612, -0.508943, 0.340051, 0.465851, -0.559434, -0.186236, -0.43607, 0.224342, 0.660185, 0.175344, 0.472536, -0.256183, 0.442823, -0.391383, 0.232149, -0.467333, -0.322719, 0.387687, 0.181742, -0.605624, 0.082538, -0.539941, 0.252308, 0.512824, 0.741311, 0.11367, -0.15216, 0.0618709, 0.533341, -0.113278, -0.397351, -0.11704, -0.0163693, -0.119766, 0.0994029, 0.0314273, -0.0856961, 0.0183301, 0.0881639, 0.127852, 0.0566571, -0.090606, -0.180487, -0.0691645, 0.0349216, -0.170169, -0.0407855, 0.107656, 0.446117, -0.0107968, -0.0600266, 0.227176, 927098e-8, -0.0360963, -0.265417, 0.256073, 0.21528, -0.227433, 0.11304, -0.279649, 0.109719, 0.140144, -0.109973, 0.123809, 0.0697566, -0.195042, 0.0394148, -0.208517, 0.0363228, -0.114946, -0.019358, 0.224452, -0.143937, -0.340549, -0.0589637, 0.179187, 0.206856, 0.236401, -0.112234, -0.093685, 0.129338, 0.0316329, 0.153491, 0.153778, 0.128059, 0.0565459, -0.304737, -540652e-8, 0.280907, -0.124308, -0.198231, -0.0693966, 305194e-8, -0.0521473, 0.0495448, 0.238675, 0.0782103, -0.0988178, -0.067127, -0.0333874, 0.0658859, -0.0723281, -0.0230045, 0.279498, 0.0685895, -0.256548, 0.26697, -0.190584, 0.123264, 0.0382024, 0.0408114, -0.0209711, -0.28556, 0.46282, 0.145584, -0.0148853, 0.387331, -0.0688036, -0.420892, -0.284231, 0.30548, -0.0218677, 0.108835, -0.0371249, 0.0450045, -0.108149, 0.0137537, 0.0855532, -0.08661, -0.235979, 0.826752, 0.167619, -0.196284, -1.23449, 0.0530813, 1.26152, -0.150192, 1.25821, 0.407132, 0.0970658, -0.182922, -0.300374, -0.115473, 0.102658, 0.196871, -0.408254, 0.0211348, 0.490379, 0.257717, -0.109635, -0.412661, 0.27499, -0.475716, 0.169681, -0.236734, -0.0709987, 0.312172, -0.593397, -0.837511, -0.130544, 0.150104, 0.104369, 0.0338024, 0.245197, -0.379809, -0.238808, -0.201111, 0.581448, 0.0643686, 0.306098, 0.298666, -0.048221, 0.154457, -0.254135, 0.289637, 0.0775688, 0.154738, 0.398878, 0.23704, 0.0687243, 0.249686, -0.357811, -0.452218, 0.51966, 0.445307, -0.0962114, -0.0499977, -0.490097, 0.396118, 0.181434, -0.271022, 736324e-8, 0.219492, 0.0160788, -0.150202, -0.27876, 0.227032, 0.464654, 0.144558, -0.440895, -0.347336, -0.25919, -0.269954, -0.293791, 0.0384674, 0.0238709, 0.0960704, 0.0742035, 0.229184, -0.264419, -0.303973, 0.0616101, 0.324989, 0.193437, -0.556255, 0.160094, -0.0318296, -612177e-8, 0.121208, -0.333597, -0.0836695, 0.282339, 0.0559069, 0.0850858, 0.178593, 0.230377, -0.0956009, -0.368574, 0.0812735, 0.19178, 0.154333, 0.0148471, -0.285931, -0.257958, -0.327449, -0.163209, 0.0560859, 0.0533318, -0.213399, 0.0868532, 0.247948, -0.138641, -0.208888, 0.326022, 0.177457, 0.160146, -0.258691, 0.225359, -0.0379726, -0.153115, 0.155682, -0.157175, 0.0107078, 0.185219, 0.293433, 0.225591, 0.0676867, -0.0656218, -0.131178, -0.136545, 0.217998, 0.147457, 0.135515, 0.264805, -0.115698, 0.0431914, -0.22405, -0.2157, -0.282027, -0.126822, -0.122678, 0.190665, 0.300693, 0.248368, -0.0927825, 0.18455, 0.323502, 0.19226, -0.32317, 0.287052, 0.130713, -0.0702462, 0.195157, -0.412748, -0.263728, 0.0880308, -0.0149628, 0.0808475, 0.318389, -0.107017, 0.11603, 0.48107, -0.568063, -0.353741, -0.376035, 0.246757, 0.441669, 0.334758, 0.774973, -0.162503, 0.505248, -0.461312, 0.535228, -0.422936, -0.16979, 0.243363, 0.5565, -0.236711, 0.251979, -0.478799, -0.119094, 0.762628, 0.802434, 0.0843613, -0.494749, 0.373751, 0.392481, -0.494271, -0.529156, -0.201248, 0.330409, 0.27658, -0.183125, 0.0985636, -0.130734, -0.0528653, -0.0971066, 0.180021, 0.0311448, -0.3539, 0.0111882, -0.550843, 0.137594, -0.213553, 0.0603604, 0.135713, -0.689093, -0.230026, 0.0972879, -0.417062, 0.522567, -0.156632, 0.395769, 0.19351, 0.626526, 0.0993472, -0.156312, 0.230157, 0.775323, -0.118592, 0.0946678, -0.416684, 0.25225, -0.699773, -0.047394, 0.082434, -0.121473, -0.0848048, -0.0796615, 0.465153, 398483e-9, 0.249127, -0.0696179, 0.180633, -0.0445551, -0.0248828, 0.0749875, -0.0768721, 0.155624, -0.233631, -0.050449, 0.110478, -0.147598, 0.0665945, 0.134654, 0.0681033, -0.115301, 0.0968455, -0.166257, -0.0607382, 0.0406579, -0.174861, -0.298243, 799645e-8, 0.125194, -0.133442, 0.0586985, 0.190935, -0.166888, -0.323023, -0.0585321, 0.337504, 0.0423201, 0.134629, 0.174737, -0.192245, -0.0125766, -0.1853, -0.0450837, 0.134263, 0.172188, 0.116672, -0.0962246, 0.12455, -0.0701994, -0.185977, -0.31844, 0.288387, 0.201683, -0.137565, -0.105517, 0.267541, 0.0240953, 0.0693679, -0.0244674, 0.148345, 0.253897, 620539e-8, -0.0181873, -0.11238, -0.0627711, 0.122389, 0.273275, -0.149492, -0.206458, -0.328917, -0.0745889, -0.234338, -0.162503, 0.21089, 0.0152222, 0.18854, 0.170447, -0.0528312, -0.164927, -0.0750451, -0.0491096, 0.0864022, -0.131525, 0.185787, -0.0632083, -0.270115, 0.284285, -0.340706, 0.110436, 0.0734899, -0.0703315, 0.186001, 0.0220943, 0.150583, -0.0159891, -0.206355, 0.014155, -0.028513, 0.0550914, -0.270936, 0.069162, -301242e-8, -0.0524975, 0.0720096, 0.0233639, -0.0734627, -0.0785707, -0.0549699, -0.364475, -0.379377, -0.194576, -0.165718, -0.211884, 0.128106, 0.416535, -0.0280842, -0.034965, 0.177688, -0.234264, 783677e-9, 0.0217734, -0.10672, 0.0793395, -0.179148, -0.191549, -0.161503, -0.405856, 122883e-8, 0.292016, 0.229268, 0.204046, 0.250625, -0.19672, -0.502104, 91289e-7, -0.321945, -0.165003, 0.0628508, -0.328949, 0.227121, -0.0430722, 0.159711, 0.0596416, 0.134635, 0.200502, 0.062959, -0.319386, -0.197411, -0.072882, -0.400099, 0.296749, -0.134655, -0.180189, 0.207776, 0.242233, 0.0767405, 0.13021, -0.0122962, -0.224042, 0.11897, 0.126403, -0.145955, 0.266042, 0.224435, -0.187488, -0.199363, 0.244805, -0.0922047, 0.0681265, 0.191666, -0.187431, 0.197113, 0.118928, 0.286193, -0.114878, 0.253395, 0.185463, 0.198894, -0.298927, 492253e-8, 0.254527, -0.119214, 0.168802, 0.129196, -0.0133357, -0.0410104, 0.0800995, 0.205465, 0.186895, -0.0103948, 0.312888, 0.123841, -0.237249, -0.215755, -0.134367, -0.171975, 0.327915, 0.503064, 0.157908, 0.25954, 0.139238, -0.361601, 0.227638, -0.307821, -0.0408424, 996982e-8, 0.135094, -0.269149, -0.566154, -0.376364, 0.310644, 0.0955817, -0.111702, 0.240153, -0.0570724, 0.151586, 0.275989, -0.0205625, -0.327061, -0.11799, -0.11955, 0.0581132, 0.0819689, -0.0732396, 276965e-8, -0.172913, -0.0996789, 0.564267, -0.105202, 0.126081, 0.576639, 0.184218, 0.0703947, -0.126599, -0.193572, -0.107442, 0.245836, 0.270784, 0.127875, 0.0369124, 0.143448, 0.133327, -0.110365, -0.0623915, 0.275771, 0.0222155, -0.0181802, 0.0377675, 0.184325, -0.13496, -0.0301406, 0.10726, 0.0944351, 0.0809385, -0.254008, 0.0700515, 929329e-8, -0.307727, 0.0267836, -0.257811, 0.207424, 0.0342818, 0.231677, -0.0192333, 0.0598151, -0.108177, 0.118496, 0.0586324, 0.131763, 0.439903, 0.0735319, 0.0913749, 0.225397, -803364e-8, -0.235316, 0.0677493, 0.130185, -0.123629, 0.210182, -0.238951, -0.0761605, -0.0178225, -0.246844, 0.0281016, 0.219089, 0.139902, -0.0642525, 0.0415535, -0.0349268, -0.160266, -0.211717, 0.33302, 0.0337108, 0.416361, -0.100083, -0.053956, -484668e-8, -0.16437, 0.131838, 0.14412, 0.387392, -0.208703, 0.142153, 0.149139, -0.18497, -0.0428141, 0.0537266, 0.170337, -0.274512, 0.195145, -0.0470554, 0.0221533, -0.168422, -0.313927, -0.16645, 0.0823809, -0.0628533, 0.169123, -0.11838, 0.111511, 696019e-8, -0.0440162, -0.0532139, -0.110618, 0.161948, -0.218268, -0.159139, -0.321863, 0.101934, -0.142708, 0.0252265, 0.135591, -0.0280019, -0.130206, -0.0159567, -0.143503, -0.0899184, 0.0425673, -0.370762, 0.199984, -0.0409594, 0.0841468, -0.0503821, 0.200245, -0.253537, 0.141596, 0.159952, -0.0536823, 0.0178492, -0.0383618, -0.275974, -0.240604, 0.0364633, 0.191314, 0.168777, 0.063624, -0.149499, 0.0211829, -0.0189557, 0.0276191, -0.0294603, 0.0935207, -59957e-7, 0.241152, 0.032393, 0.0662998, 0.0470262, 1915e-6, 0.227498, 0.136623, 0.0270877, -0.199992, -0.111746, -0.0970186, 0.201297, 0.173843, 601901e-8, 0.0505069, 0.168118, 0.0398644, 0.178867, 0.204895, 0.171287, 0.205472, -0.122247, -0.0299769, 0.175793, 0.130411, -370374e-8, 33709e-7, -0.0907389, -606902e-8, 0.0590309, -0.016461, -0.105123, 0.119523, 0.251358, -0.322333, 0.199294, 0.149822, 0.0405583, -0.043806, 0.0451777, 0.103531, -0.198246, -0.0287986, -0.10778, 0.177883, -0.12653, 178655e-9, 0.141706, -0.0618176, 0.185301, -0.0117678, -0.138068, -0.0460055, 0.219358, -0.0394464, 0.0194683, -0.176688, -0.0818175, -0.184683, 0.113493, -0.172149, -0.0854591, 0.174766, -0.177814, -0.0360573, -0.109358, 0.367034, -0.304787, -0.0737368, 0.267907, -0.0380918, 0.0467546, -342946e-8, 0.167432, -0.0661154, 0.0648884, 0.0314214, 0.169503, 0.0187172, 0.204114, 0.123206, 0.0671271, 0.0253005, 0.123727, 0.148432, -0.131503, -0.146576, -0.170744, 0.289355, -0.0734986, 0.239622, 211317e-8, -0.227154, -0.156707, 0.0864714, -0.169651, 0.0793332, 0.19734, -0.0548584, -0.169195, 0.250518, 0.233608, -0.152804, 0.174949, 0.413157, -0.205624, -0.17614, -0.20964, -850005e-8, -0.0308552, 0.0437921, -0.167682, 0.129011, 0.168703, -0.254418, -0.211836, 0.118276, 0.0163293, -0.0128681, -0.149572, -0.486646, 0.177903, -0.274041, 0.275698, -0.125676, 0.0583516, -0.25095, -0.0225757, 0.149117, -0.187461, 0.402781, -0.189, -0.0432081, -0.0675416, -0.161119, -0.272396, 0.124387, 0.338996, -0.1679, 0.107696, -0.0343027, 0.199357, 0.347322, 0.179819, 0.0122787, 0.0353953, 0.330518, 0.0628702, 0.0188433, 0.136196, -0.283018, 0.129765, 0.332182, -0.0953302, -398325e-8, 0.222788, 0.1965, 0.0494566, -0.0788077, 0.0973974, 0.104574, 0.150842, 0.146596, 0.173436, 0.0830408, 0.0680511, -0.178447, -0.130647, 0.0586259, 0.0658607, 29939e-7, 0.0938317, 0.0951675, -0.190463, 0.0548048, -0.0812947, -0.122583, 0.0181032, 0.0436202, -0.158254, -0.223863, 0.204199, -0.0536533, 0.148558, 0.297865, -0.118509, -0.203669, -0.0973913, 363256e-8, -0.0548406, 0.0136079, -0.0644941, 0.0458832, 0.180787, 0.284042, -0.0562698, -794786e-8, 0.0465565, -0.0625226, 0.0686124, -0.0183475, 0.357633, -0.228329, -0.0327251, -0.105516, 0.0223082, -0.0600326, -0.0643207, 0.271832, 0.0992748, 0.315413, -0.334878, -0.0581631, 0.0323151, -0.0650209, 0.164905, -0.278545, -0.304273, -0.257774, 0.163862, -0.2234, -0.124353, 0.0352927, -0.138805, 0.209098, -0.365456, 0.474279, -0.257535, 0.132568, 0.216359, 0.371585, 0.10767, -0.0392552, 0.421304, -0.116892, -707841e-8, 0.112026, 0.0550213, 0.0400504, 0.171503, 0.32333, 0.0222262, -0.28597, 0.168131, -0.0995116, -0.0391346, 0.234055, 0.0609158, -0.157216, -822767e-8, -0.15718, 0.110447, 0.242193, 0.0800216, 0.130354, -0.184445, -0.119865, -0.483107, -0.0469499, -0.146117, 0.131517, 0.0465044, 0.164009, -0.0520051, -0.189993, -0.0754336, -0.0839295, 0.184249, 0.230283, -0.198693, 0.0619922, 0.0184468, 0.0405307, -0.368944, 487516e-8, 0.266776, -0.0909485, -0.251308, 0.0610455, -0.172703, -0.0717245, 0.25312, 0.214711, -0.363547, -0.0592262, 0.119412, -0.0455394, 0.152055, -0.234408, -739748e-8, -0.648579, -0.0831509, -0.0982998, -0.137748, 0.056012, 0.322574, -0.089804, -0.140267, 0.469484, -0.464688, -0.12309, 0.363432, -0.0106404, -0.11727, -0.269572, 0.324036, -0.207508, -0.173024, 0.155615, -0.119441, -0.108416, 0.0688638, 0.305296, -0.0573086, 0.0781335, 0.0932887, -0.233603, -0.16446, -0.0656927, 0.103554, 0.180825, -0.151856, 0.134504, -0.0274985, 0.0307686, 0.260293, 0.0406442, 0.181195, 0.333167, 0.0123517, 0.156652, -0.347051, -0.196501, 0.335702, -0.0801185, -0.0813862, -0.0947135, 0.40393, -0.269378, -0.291915, 0.062142, -0.153715, -0.0177369, -0.105308, -0.465773, 0.0113315, -0.473084, 0.281708, -0.120065, -0.042514, -0.0257717, -0.0796493, 0.024741, -0.0747414, 0.17581, -0.0643481, 0.0690494, -0.0260798, 0.0424776, -0.113736, -0.148249, 0.147771, -0.0411947, -0.122918, -0.194704, 0.313305, 0.303314, -335398e-8, 0.232267, -0.190888, -0.0380207, 0.202184, 0.158328, 0.134067, 0.0797512, -0.140286, 0.286627, -0.0705689, 0.33663, 0.140147, 0.195118, -0.136987, -0.0248642, -0.14561, 0.0302738, -0.0520538, -0.392076, 345807e-8, 0.061185, -0.107291, 0.196109, 0.0764588, -0.127429, -0.254246, 0.12631, -0.0621017, 0.246006, 0.0754903, -0.307612, -0.272044, -0.219935, -0.148395, -0.2482, 0.0724577, -0.103499, 0.124226, 0.224508, -0.0893311, -0.280075, 76906e-7, -0.160763, -0.143827, -0.037829, -0.258178, -0.0268542, 956116e-8, 0.0740847, 0.158729, 0.314587, -0.202373, 0.16092, -0.0919068, -0.135284, -0.276949, -0.0193504, 0.210343, -0.170597, -0.0232947, -0.103146, -0.197235, 0.149978, 0.290199, 614694e-8, 0.13918, 0.361031, -0.157908, 909855e-8, 0.199027, -177529e-8, 0.0678319, 0.104482, -0.0334894, 0.102496, -0.143305, 0.131881, 0.0844111, 0.0123498, -0.0406816, -0.0608813, 0.202536, 0.0595614, 0.074191, -0.0527126, -837201e-9, -0.0626475, 0.0291991, -0.254858, -0.122032, 0.0457713, -0.0110577, 0.0260515, -0.219179, -0.0233324, 0.024116, 0.15216, -0.150269, 0.564685, -0.0319348, 0.204396, -0.0488027, -0.128943, 0.0102775, -0.118852, 0.268086, -0.218615, 0.197972, -0.0593665, 0.206078, 0.0961543, -0.0538087, -0.14284, -0.384656, 0.190459, -0.0874222, -129726e-9, -0.100804, -0.128509, 0.132682, -0.192455, 0.251536, 821548e-8, -0.230545, 0.146158, 0.283805, -0.0821104, -0.0967638, -0.0527167, -0.130363, -0.526226, -0.129396, -0.0634813, 0.167858, 0.199962, -0.0571704, -0.453036, -0.187178, -0.418608, -0.199735, -0.155853, 0.173517, 0.059793, 0.182537, -0.0660849, -0.420902, 0.0457022, -0.0836935, -0.109641, -0.160854, 0.148462, 0.305728, -0.29961, -0.0652543, -0.145546, -0.0761268, 0.143224, 0.167912, 0.185143, 0.210928, 0.0271486, 0.0233235, -0.370063, 0.100363, -0.221005, -0.138976, 0.102688, -0.0269262, -0.484967, 958586e-8, -0.0909784, -0.24334, 0.0550074, 0.153118, -0.0561893, -0.051983, -0.216426, -0.320026, -0.149142, -0.157, -0.162521, 0.0861158, 0.0256372, 0.241012, 0.171211, -0.127229, -0.0455679, -897207e-8, -0.112213, 0.152193, 0.0205819, -0.0722992, -0.192367, -0.1782, 0.0329213, -0.0483223, 0.0588979, -968936e-9, -662617e-8, -0.0271743, -0.311838, -0.116416, -0.536398, 0.0954492, -0.250769, -0.0301394, 0.114598, -0.149734, 0.0784568, 0.139334, 0.502118, 0.0632222, 0.0178907, 0.15156, 0.0634832, -0.199046, 0.0168437, 0.196517, -0.0315913, 0.13377, -0.0763465, 0.0560914, 0.0533031, 0.155999, 0.167453, -0.0882628, 0.168113, -0.12389, -0.151669, 0.10806, 0.133271, 0.119055, -0.153322, 0.024388, 0.21038, 0.110043, -0.110071, -0.349028, 0.233793, -0.0614721, 0.196596, -0.22109, 0.202031, -0.216429, 0.143239, 0.412895, -851144e-8, 0.237396, 0.0880043, 0.318354, -0.184786, 0.021098, 0.100223, 0.314919, -0.158511, 942056e-9, 0.126502, -0.0238223, -0.220777, -0.0244953, -0.135028, -0.0813541, -0.0138208, 0.0182948, -0.167553, -0.0452934, -0.154025, 363217e-9, -0.240984, 0.0965015, -0.0755279, 0.164001, 0.106547, 0.0794536, 0.0983245, -0.150142, 0.0593055, 0.146504, -0.150925, 0.0561203, 0.392143, 0.136789, 0.0399905, 0.16298, -0.442664, 0.175435, 0.24744, 0.163304, -0.0299094, 0.109956, 0.288956], bias_ih: [-191776e-8, -0.0955856, 0.230964, 0.208172, 0.0786791, 0.134102, 0.313632, 0.0945511, 0.256052, 0.0632458, 0.194526, 0.0858853, 0.125366, 0.189003, -0.060678, 0.309218, -0.245516, 0.117329, 0.283607, -0.122481, -0.0503379, 0.0961055, 0.132413, 0.146587, 0.148518, -0.113285, 0.0287727, -0.0320197, 0.0651737, -0.105405, 0.0897831, 0.111132, 0.0267765, 0.319371, -0.0445221, 0.107703, -0.0559804, 0.187396, -0.0320847, 0.279932, 0.0467104, -0.141788, 0.046444, -0.411898, 0.0438472, 0.0480737, -0.296666, 0.0264636, 0.0135887, 0.245669, 0.0169362, -0.033333, -0.424006, -0.723751, 0.135634, 0.175815, -0.182228, -0.073817, -0.263362, 0.0495261, 0.288079, 0.0224729, -0.4828, -0.16601, -0.0271083, -0.180456, 0.258674, 0.0132497, 0.245746, -0.0264438, -0.304336, -0.157164, -0.161099, -0.0879057, -0.0198089, 0.215865, -0.190217, 0.143641, 0.105759, -0.0877364, -0.128799, -134746e-8, 0.11863, 0.137497, -137679e-8, 0.0160541, -0.0808178, -0.169275, 0.0972637, -0.0713357, -0.153085, -0.0291388, 0.148433, 0.19474, -0.153228, 0.0987962], bias_hh: [0.171495, 0.19227, 0.0840265, 0.387429, 0.249825, -0.101567, 0.121801, 0.0742088, 0.14187, 0.0388539, 0.174962, 0.0604814, 0.17404, 0.0776313, -0.058299, 0.389307, -0.0795562, 0.0443954, 0.383929, 0.126805, -615508e-8, 0.128157, 0.268668, 0.209969, 0.258061, 0.0609146, 0.0149392, -0.0662686, 0.131607, 0.114366, 0.0670476, -0.0128888, 0.303942, 0.305428, 0.21912, 0.206902, -0.0707326, 0.114694, -0.206885, 0.186049, 0.232228, 0.0925508, 0.106865, -0.274323, 0.124096, -0.0508274, -0.33394, 0.0203533, -0.0160089, 0.0844462, -0.181202, 0.0577002, -0.400474, -0.529029, -0.0966594, 0.0347225, -0.194541, 0.0927729, -0.137131, 0.0424661, 0.21387, 0.0682819, -0.658423, -0.215259, 0.0178756, -0.263335, -0.0507984, 0.176908, 0.221073, 0.0379063, -0.196691, -0.0230028, -0.096926, -0.161405, -0.0847808, -0.0888964, -0.187076, 0.0160439, -0.0283598, 0.0543879, -0.0246361, 0.0204728, 0.113124, 0.168026, -0.062108, -0.137188, -0.0443333, -0.151219, 0.0289352, -0.131931, -0.208717, -0.0890412, 0.153241, -0.107027, 0.189317, 0.037895] }, { weight_ih: [-0.560423, 0.180262, 0.0990651, -0.394769, 0.161983, 0.779654, -0.266869, -0.0774494, 0.140363, -0.023666, -0.0402608, 0.0799652, -0.207427, 0.414672, 0.458485, 0.170236, -729925e-8, -0.108488, 0.311003, -0.0927833, -0.396113, 0.15018, 0.26714, -0.212887, -0.0904155, 0.149345, -0.234806, 0.11903, -0.223802, 0.0866893, 0.303132, 0.234879, -0.0413866, -0.0296126, 0.0183331, 0.0657032, 0.0577695, -0.172378, 0.0119067, 0.0649033, -0.243385, -0.117562, -0.161933, -0.0663464, -0.0917577, -685055e-8, 0.153661, 0.0520479, -0.0684503, -0.0183646, 0.172935, 0.113239, -0.0192118, 0.219961, 0.163069, -0.0442269, 0.11455, 0.0112483, 0.0746047, 0.0405986, 0.0154325, -0.199883, 0.297618, 0.181852, -0.0690674, 0.0464323, 0.0731545, -0.219254, 0.104751, 0.145158, -0.0693993, 0.0441299, 0.0548414, 0.0155907, 0.0737717, 0.0546143, 0.0682631, 0.0160037, 0.370144, 0.0664646, -0.284436, 0.192924, 0.30857, 0.0453178, -0.0123682, 0.275595, 0.12053, -0.0250011, -0.0922864, -0.0832433, 0.0138053, 0.104869, -0.128879, -856932e-8, 0.298109, -0.149875, 0.0917443, 0.0380626, 0.126898, 0.0915942, -0.11958, -0.108158, -0.0259498, -0.123497, 0.105649, -0.299401, -0.30113, -360209e-8, 0.0900824, -0.0226356, 0.446398, 0.220544, -0.491011, -0.0919032, 0.376825, -0.0494715, 0.0746756, 0.384719, 0.336167, -0.107399, -0.0694339, 0.0739229, 0.0847413, 0.322083, -601996e-8, -0.271075, 0.361022, 0.255529, -0.359957, -0.178771, -0.0302456, 0.261015, -0.162759, -0.604831, 0.21865, -0.0190769, -446377e-8, -0.279463, -0.0696554, 0.123109, -0.239448, 0.217868, 0.0873174, 0.189424, -0.0832037, -0.173701, 0.244928, 0.18601, -0.0586963, -0.0918546, 0.222469, -0.151024, 0.053601, 0.0419664, 0.13777, -0.156875, -782696e-8, 0.517223, 0.644627, -0.0155561, -0.108815, -0.17017, -0.079121, 0.139804, 0.111624, 0.135913, 0.0755475, 0.349215, 0.076352, 0.304116, 0.12066, 0.0147186, -0.0129963, -0.155227, 0.177597, -0.144813, 0.042033, -0.306227, -0.274795, -0.0231099, -0.0248269, 0.450594, -0.340899, 0.319502, -0.0796171, 0.251497, -0.258157, -0.19602, -0.223836, 0.105081, -0.131493, 0.314744, 0.128501, 0.238564, -0.271366, -0.812168, -125924e-8, 0.439816, 0.260505, 0.392494, 0.417074, 0.0773941, -0.114685, -0.0134117, 0.122244, 0.055894, 742886e-8, -0.0780454, 0.116509, 0.0689547, -0.140487, -0.352383, -0.277211, -0.0128266, 0.197582, 0.148017, -0.508737, -0.253592, 0.326844, -0.31077, -0.578667, -0.0537818, 0.310885, -0.490786, 0.301705, 0.188053, 0.0508418, -0.441713, -0.0139686, 0.223024, -0.0103285, 0.286735, 0.171881, -0.113646, -0.319013, 0.0377184, -0.147744, -0.0952255, 0.235167, 0.201141, -0.164791, 0.377352, 0.467083, -0.0367239, -0.197312, 0.18547, 0.297353, 0.281981, -0.339268, -0.313974, 0.326694, -0.105004, -0.168887, -0.474623, 0.532471, -0.57352, -0.0608417, 0.0142119, 0.135453, -0.0106807, 0.403092, -0.0303509, -0.281917, -0.0646326, -0.0528419, 0.07416, 0.025201, -0.145541, 0.0499694, 235699e-8, 0.361946, 0.160617, -0.114978, 0.200483, -0.0988652, 0.0752662, -0.0710943, 0.252516, -0.271847, 0.0642584, 0.436578, -0.0999836, -0.0610523, -0.180099, 0.0457694, -0.132346, 0.0555018, 0.0556101, 0.0247371, 0.0271226, -0.0237282, -0.378974, -0.116791, -0.123568, -0.0154968, 0.310045, 0.78173, 0.281938, -0.1709, 0.0897326, -0.336065, 0.145691, 0.667864, 0.231662, 0.112566, 0.171672, 0.207198, 0.361735, -0.412674, -0.234489, 0.20993, 350801e-8, -0.27371, 0.408088, -0.0157907, -0.591573, -0.364806, 0.331192, 0.076737, -0.0225063, -31836e-7, -0.0562037, -780976e-8, -0.254907, 0.121992, 0.0824646, -0.187499, 0.263826, 0.308296, 0.119261, -0.231092, -0.147402, -611323e-8, -0.0722317, 0.47918, 0.334484, -0.0677457, -0.0412746, 0.407719, 0.0329312, -0.149499, 0.433233, 0.195557, 0.151185, -0.229687, -0.144496, -0.121046, 0.0260165, -0.234406, -0.138314, 0.430671, 0.34057, -0.0726242, 0.127291, 0.229851, 0.273672, 0.217749, -0.0368089, -0.0257271, -0.106046, -0.110229, -0.146937, 0.0774815, 0.0600028, -0.0284126, -0.0708538, -0.268221, 0.048899, -0.030082, 0.0225656, -0.0479933, 0.0899732, -0.134239, -0.435731, -0.0335345, -0.112129, 0.255687, 0.0327318, -0.326224, -0.0329611, 0.0948699, -0.0876851, -0.167063, -0.0919559, 0.148984, 0.26411, -0.135166, -0.386477, 0.0397534, 0.33874, 0.236554, 0.69941, 0.459004, 0.202504, -0.14488, -0.038004, -0.0192846, -0.18338, 0.481165, 0.0946476, -0.085129, 0.126229, 0.0150336, -0.209716, -0.171058, 0.413179, 0.161384, 0.106669, -0.335815, -0.106725, 0.118619, -0.46092, -0.531014, 1298e-6, 0.218807, -0.184348, -0.0690229, -0.144961, 0.121874, -0.104339, 0.0112628, 0.115197, -0.0552267, -0.0920219, 0.074705, 0.0309846, 0.012657, 0.04384, 0.153103, 0.153182, 0.838472, 0.170301, 0.112011, 0.280437, 0.281902, -0.0137788, -0.0465952, 0.335556, 0.137279, -0.218779, 0.124779, 0.0252539, -0.0186136, -0.262639, 0.132706, 0.225612, 0.160128, -0.090796, 95281e-7, 0.197658, 0.145157, -0.270256, 0.103617, 0.24746, -0.0778978, 0.471334, 0.500854, 0.152362, -0.0100994, 0.0166263, -0.268366, -0.0427695, -0.18833, 0.41372, 0.13845, 0.249412, -0.109339, 0.0895922, -0.226282, 0.235765, 0.0895881, -0.0995538, 0.129541, -0.195435, -0.143927, -0.0446052, -0.259025, 0.210925, 0.1889, -0.242285, 0.170888, 766839e-8, -0.217155, -0.221612, 0.0384251, 0.503403, -0.09871, 0.808375, 0.584711, 0.08194, 0.243633, -0.232157, -0.0494095, -0.128107, 0.142836, 0.342565, -160539e-8, 0.372543, 0.49478, 0.200294, -0.800481, 0.874601, 0.606637, 0.345429, -0.114692, -1.05681, 0.337334, -0.321521, -0.424112, 0.235129, 0.0332447, 0.181453, -0.4321, 0.0269605, -0.113228, -0.0802532, -0.24353, 0.191733, 0.126274, -0.176479, -0.178686, -0.575356, -0.0911697, -0.0562701, -0.219305, 0.349751, -0.226298, 0.178417, -0.0715899, 0.177791, 0.65096, 0.156677, -0.125748, 0.220004, 0.245624, -0.341864, 0.0958481, -0.155099, 0.292019, 0.385216, 0.323919, 0.280768, 0.249859, -0.075962, -0.136509, -0.108513, -0.0623936, 0.228556, -814293e-8, 0.369793, 783029e-8, -0.526039, -0.691859, -0.065628, 0.0667754, 0.012293, 0.145225, -0.178977, 0.115284, -0.367957, 0.0350464, 0.141949, 0.0442962, -0.134759, -0.282156, 0.377636, -0.2047, -0.205309, -0.0994755, -0.0497063, -0.124278, -0.0165734, 0.18131, -0.0401213, -0.0820585, 0.216906, -0.26617, 0.190529, -0.135592, -0.325717, 0.0411892, 0.106891, 0.11849, 0.308518, 0.41723, 0.13782, 402492e-10, 0.0675077, -0.12252, 0.248664, 0.262163, 0.443667, -0.13332, -0.132154, 0.187608, 0.0750724, -0.209248, -0.18361, 0.0145912, 0.09378, 0.0255605, 0.239167, 0.166509, -0.364543, -0.247828, 0.19148, 0.127092, -0.257565, -0.499958, -0.063699, 0.15809, -0.134518, 0.304802, 0.559383, 329022e-8, -798845e-8, -0.103488, 0.129631, -0.0822511, 0.225301, -0.288974, 0.214332, 0.181779, 0.125878, -0.155541, -0.141573, -0.127796, 0.209701, -0.496153, -0.246811, 0.0473462, -0.201621, 0.236641, 0.102052, -0.270191, -0.0204917, -0.0760119, 0.0972994, 0.0546949, 0.026415, 0.377196, -402692e-8, -0.345348, -0.0363843, -0.54309, -0.384105, -0.181069, -0.0674226, -0.147992, -0.0879323, 0.102523, -0.23258, 0.184296, -0.227661, 0.0732018, -826448e-8, -0.0808968, 0.0718512, 0.258173, -0.209751, -0.0823449, 0.280876, 0.0668383, -536385e-8, -0.765215, -0.0262943, 0.380721, 0.401339, 0.0246048, -0.0814276, 0.377205, 0.0894984, 0.359117, -556858e-9, -0.0958009, 0.169794, -0.204175, -0.0976925, -0.0817338, 0.300241, -0.189314, 0.0217488, 0.0405246, 0.0177839, -0.110624, -0.106493, 0.442212, -0.137402, -0.190981, -0.0537581, 0.363556, 0.0469132, -0.0803897, 0.805616, -0.128038, 0.375262, -0.367988, -0.824384, -0.157352, 0.301201, -0.156788, -0.19174, 0.562739, 0.120389, 0.0603684, 0.0694565, 0.121372, 0.0254214, 0.202802, 0.129653, -49907e-7, 0.292146, -0.0599198, -0.0569348, -0.117725, 0.204955, 0.107742, -0.105308, 0.257904, 0.0995621, -0.191894, 0.185147, 0.257114, 0.16007, -0.202874, 0.445298, 0.122306, -0.0257564, -0.131634, -0.49075, 0.0391744, 0.243714, -0.0904481, -0.185757, 0.18245, -0.104325, 353639e-8, -0.0724794, 0.181866, 8611e-6, 0.0613182, -0.239745, 0.120832, 0.210789, 0.0115954, 0.0335873, -0.151039, -0.244917, -0.208318, 0.130535, 0.62669, 0.209644, -0.176995, -0.316318, -0.264448, 0.159567, -0.0431098, 0.0487975, 0.0208866, -0.0217367, 0.166437, -0.414062, -0.206167, -0.183221, -0.0726012, -0.0154178, 0.134323, 0.403021, -0.0753251, 0.0307916, 0.195451, 0.291297, 0.0379241, 0.39597, 0.173674, -0.625635, -0.8381, 0.148632, 0.296102, -0.216782, -0.067679, -0.291303, -0.379439, -0.279034, 0.218864, 0.277094, -0.498495, -0.184786, 0.338917, -0.1997, -0.450599, 0.0578772, 0.105058, -0.303813, 0.0724122, 0.307889, 0.0708653, -0.0559933, -0.173818, 0.281279, -0.276466, 0.138277, -0.0644819, -0.184362, 0.0107119, 0.149096, -0.104429, 0.403305, 0.221419, -0.0263472, -381302e-8, -0.0879491, -0.137002, 0.0611202, -0.0375054, 0.141274, -0.0441292, 0.44589, -0.0300306, 0.0374133, -0.182653, 0.264052, 0.281168, -0.149228, -0.0250948, -0.201599, -0.184704, 0.0984304, -0.378374, 0.218441, 0.300953, -0.114538, 0.253523, 0.183875, 0.140417, 0.149929, -0.0855421, 0.12656, 0.0832115, 0.108257, 0.0950946, -0.10914, -0.183774, 0.0330843, -0.156153, -0.0554178, 0.787747, 0.0628826, -0.298934, -0.184563, 0.12982, -0.0126278, 0.0135774, 0.366459, 0.0450511, 0.0263169, -0.308377, -0.280991, -0.0347098, -0.153581, 0.0465467, -0.0765709, 0.296676, 0.0101092, 0.0544794, 0.0623255, 0.239649, 0.443786, 0.0288313, -0.216076, -0.206733, 0.287883, -0.250362, -0.12499, 0.243876, 0.0296148, -0.0531084, 0.20132, 0.805517, -739785e-8, -0.0421298, -0.248652, 0.171901, 0.066941, -0.339855, 0.293276, 0.157558, -0.0338852, 0.432626, -0.275181, -0.138979, 0.140508, 0.185737, 0.139614, 0.0659353, 0.565439, -0.0979911, -0.0883251, -0.0856747, -0.173023, -0.0847781, 0.113027, 0.0631442, 0.134366, 0.215368, -0.0811049, -0.14744, -0.166901, -0.0569645, -0.064718, 0.424349, -0.0572764, -0.152031, 0.104459, -0.0707724, -0.0100551, -0.176218, 0.327187, 0.1593, -0.169701, 0.053872, -0.21951, 0.0185837, 0.0631945, -0.178559, 0.0438679, 0.180294, 0.297362, 0.145893, 0.0274205, 0.0778581, 556842e-8, -0.0290863, -0.102768, -0.110938, -0.177164, 985034e-8, -0.138004, -0.109983, 0.0292138, -0.196068, 0.214507, 0.0150827, 0.329113, -0.210634, -0.0406051, 0.264678, 0.11917, -0.0253512, 0.0827613, -0.0719559, -367035e-8, 0.0287421, 0.295389, 0.0872621, -0.0159183, -0.115097, 0.159597, 0.017153, -0.0973844, -0.569534, -0.0821673, 0.0689335, -0.304089, -0.111664, 0.102451, 0.0744388, 0.0941712, 0.351277, 0.0667525, -0.225602, -0.0467873, -0.15376, 867287e-8, -0.471108, 0.198821, -0.0706488, 0.196699, 0.368473, 0.123296, -0.0633902, 0.0795664, 0.186368, -0.225793, -0.0403087, 0.508703, 0.440073, -0.0515526, -0.198896, 0.348992, 0.374402, -0.191277, -0.0366004, -0.0728354, 0.199084, 0.293982, 0.082173, -0.187644, -0.242646, 0.0990288, -0.0800244, -0.348797, -706751e-8, -0.0505536, -0.165472, 0.0166858, 0.384977, 0.0693484, -0.10786, 0.110972, 0.214405, 0.0807078, -0.474715, 0.376556, -0.043542, 0.022196, 0.233959, -0.303998, -0.229152, 0.237231, -0.0254035, 0.179742, 0.297657, 0.115641, 0.148817, 0.0631592, -0.31363, 0.0492083, -0.071713, 0.705521, 0.295441, 0.171692, -0.0340694, 0.789411, 0.14773, -0.105371, 0.225766, -0.563715, 0.146806, -0.326983, 0.0164297, -0.0868348, -0.530132, -0.0725478, -0.240431, -0.287537, 0.0326445, 0.130353, -0.171814, -0.159386, 0.0238668, -0.443201, -0.128136, -0.248327, -0.73545, 0.0509417, 0.0439373, 0.112432, -0.0606518, -0.144369, 0.200832, 0.0484465, 0.0153565, 0.0914195, -0.156716, 0.0999282, 0.151478, 0.349009, -0.171699, 0.143456, -0.0196925, -0.229066, -0.0835211, -0.0622979, 0.0779533, 0.016114, 0.0266684, -0.287661, 0.0205964, -0.0670532, -0.272561, 0.907041, 0.13038, -0.214816, -0.266484, 0.21257, 0.205391, -0.58605, 0.395237, 0.0735347, -0.0159196, -0.176002, 0.0211344, 0.0186305, 0.0158387, 0.275547, -0.146771, -295965e-8, -0.0653427, 0.0873683, -0.0471776, -0.0568751, -0.215828, -0.162486, -0.14875, 0.337986, -0.204549, 0.0693848, 0.169746, 0.115169, -0.179725, -0.0291495, -0.473328, 0.499038, 0.176377, -0.141412, -0.142006, 0.0573116, -0.0738977, -0.673041, 0.0520967, 0.0154299, 0.129603, 0.310744, -0.0958652, 0.234324, -0.0406314, 0.106306, -0.387795, 0.188482, -0.239721, 0.0317827, -0.0173274, -0.253198, 0.328894, -0.116252, -0.555783, 0.0108364, -0.39164, 0.195271, 0.192631, -0.146004, 0.0705579, -0.0489552, 0.05312, 0.615289, -238638e-8, 0.0680846, 0.303827, -0.105994, -0.359986, 0.176744, 0.33985, 0.275171, -0.0934261, -0.123911, -0.109819, 0.293416, 0.122411, 0.232214, 0.491388, 0.351487, 0.195871, -0.351916, 0.106635, -0.300752, 0.331834, 0.0582841, 0.349325, -0.231256, -0.394184, -0.31649, -0.263311, -0.0758828, 0.185307, 0.29237, -0.158588, 0.134824, 0.131749, -0.392269, -0.314481, -0.251341, -0.237098, 0.204798, 0.133837, 0.249493, -0.0545119, -0.713658, 0.0791967, 0.725809, -0.311663, 0.538536, 0.540607, 0.142445, 0.0550871, -0.0612659, 0.0985116, 0.0262356, -0.116679, -0.23771, 0.265353, 0.250086, -0.094834, -0.240715, -0.258488, -0.0747685, -0.205252, 0.0351542, -0.329663, -0.569738, -0.0936345, -0.680481, -0.69186, -0.0320599, 0.141953, -0.0847934, 0.678629, 0.203146, -0.387437, -0.12715, -0.430763, 0.40154, 0.270794, 0.273496, 0.169501, 0.190532, 0.22939, 0.0336408, 0.290061, -0.658413, -0.0741735, -0.163879, 0.0509245, 0.131012, -0.237268, -0.246292, 0.0681586, -0.178182, 0.0952203, 0.202669, -1.02137, 0.394351, 0.439738, -0.463304, 0.111358, -0.763988, -0.152455, -0.228844, 0.325887, 0.0417934, -0.0349148, -0.0674677, 0.252251, 0.486802, -0.0887525, 0.289399, -0.256917, 0.485518, 0.0140692, 0.199847, 0.0918361, -0.378701, 0.154253, -0.53527, 0.21459, 0.0980274, -0.227687, -0.104507, 0.441988, -0.0578168, -0.445379, 0.0897573, -0.536729, 0.859806, -0.130852, -0.269022, -0.26588, -0.136422, -0.368179, -0.144986, 0.17418, 0.274877, -0.0778805, -0.457989, 0.194935, 0.536291, -0.293555, 0.504786, 0.277027, 0.0423522, 0.306014, -0.0851914, -0.219295, 0.0979717, -0.0300524, 0.0985535, 0.522986, 0.150759, 0.0416973, 0.0878797, -0.454416, 0.0226582, -0.0842039, 0.0634093, -0.177693, -0.593176, -0.124677, 0.0111226, -0.510929, 0.439593, 214072e-8, -0.367168, 0.448218, -0.188879, 961944e-8, 0.137563, 0.0438059, 0.157185, -0.188487, -0.0439716, -0.176641, -0.0231909, 0.266869, 0.29352, 0.0901084, -0.0834177, 0.0903464, -0.232143, -0.104892, 0.298416, 0.159278, 0.255542, 0.152357, 0.0623168, -0.0317828, 772989e-8, -0.232923, 0.26738, 0.192682, -0.102888, -0.095157, 0.086899, -0.0247747, -0.428144, 0.489548, 0.245548, -0.327551, -0.21031, -0.0167858, 0.306287, 0.0324072, 0.36504, 0.0491649, 0.345437, 0.38189, -0.279344, 0.21755, -0.486403, -0.424942, -0.0398875, 0.544787, -0.354576, -0.402618, -0.197114, -0.240951, -0.0985614, 0.0565676, 0.65863, -0.165183, -0.254719, -0.278578, -0.336644, -0.29124, -0.281274, -0.381728, -0.0618979, 0.408638, 0.0443745, 0.130596, -0.242701, 0.180684, 0.294938, -0.144104, 0.443682, -0.113318, 0.438252, -0.360785, 0.392939, -0.190662, 0.0362468, -0.121596, -0.692645, 0.0234942, 0.427081, -0.115393, 0.408188, 0.276591, -0.121743, -0.592032, 0.437917, -0.313638, 0.20661, 0.0139498, -0.197688, -0.283587, 0.048718, 0.0106579, -0.524661, 0.505806, 0.214895, -0.483837, -0.164732, -0.416885, 0.444754, 0.0186997, 0.251799, 0.130495, 0.110833, -694841e-8, 916536e-8, 0.180809, -0.513713, -0.532139, -0.224022, 430673e-8, 0.217636, -0.358136, -0.20341, -0.148363, -0.424706, -0.0843002, 0.0925779, -0.711197, 0.243999, 0.370457, -0.106586, -605655e-8, -0.30004, -0.195581, -0.466147, 0.469016, 0.156271, 0.0279466, -0.533209, -0.0609438, 0.328593, -0.358002, 0.197481, -0.178361, 0.0362656, -0.0876286, 0.205929, 0.146425, -0.355174, -0.276912, 0.125076, 921607e-8, 0.663719, -0.204345, -0.224029, 0.311885, -0.275204, -0.0186166, -0.156608, -0.520885, 0.0286286, 0.270497, -0.265811, -0.380452, -0.26724, -0.213373, -0.746978, 0.385411, 0.040724, -0.656937, 0.300861, -0.907228, -0.521636, 0.361116, 0.0347545, 0.0470506, -0.210842, 0.0518187, -0.232605, 0.243061, -0.646931, -0.220124, -0.0863604, 0.0592656, -0.304687, -0.206768, 894303e-8, -0.123929, -0.234128, 0.300177, 0.101219, -0.363972, 0.233019, 0.684111, 0.308993, 0.209161, -0.0813702, -0.161837, -0.262671, 0.369253, 0.441303, -0.439763, -0.175232, -0.557482, 0.121265, 0.242709, -0.114847, 0.374601, 0.10691, 0.421592, -0.45635, 0.568255, -0.101765, 0.273194, 0.422223, 0.433029, -0.518416, -0.343958, -0.642219, -0.23224, 0.180867, 0.0763505, 0.296764, -0.18838, 0.226078, 0.149462, -0.433138, -0.485892, -0.0994934, -0.0435338, 0.266761, 0.0865319, -0.330436, 0.342644, -0.291496, -0.0197988, -0.280487, -0.0497507, 0.610128, -0.131417, -0.107611, -0.901827, 0.0409957, -0.23877, 0.107561, 0.029174, -0.213331, -0.453745, 0.162472, 0.30577, 0.054836, 0.310967, -0.0102102, -0.144119, 0.237518, -0.297957, -0.281101, 0.260999, 0.214337, 0.20726, 371058e-8, 0.466589, -0.410354, -0.292389, -0.038414, -0.181357, -0.0221751, -0.0884065, 0.511523, 0.0384834, 0.333969, 0.29761, -0.169874, 0.116891, 0.0954542, -0.119047, 0.0286524, 0.154737, 0.151075, 0.253557, -0.170174, 0.296812, -131089e-8, -0.811414, -0.0769128, 0.622446, 0.0505758, 0.424736, 0.0324079, 0.432895, 608675e-8, 0.0183828, 0.513324, 0.231332, 0.380652, 0.124755, 0.0623754, 0.0800102, -0.0578289, 0.0943637, 0.251737, -0.196208, 998953e-8, -0.0979536, 0.0944999, 0.348155, -0.104094, -0.113666, -0.113952, -0.113319, -0.0901665, 0.15321, 0.272763, 0.0655732, 0.0404215, 0.019257, 0.151972, 0.0940813, -0.117343, 0.142497, 0.384827, -0.139312, -0.114193, -0.109051, 0.357977, 0.239745, -0.269926, 0.151146, 221559e-8, 0.0460564, -0.150701, -0.268685, 0.238006, 0.271514, 0.160769, -0.0356875, 0.134347, 0.103665, -0.0829713, 0.221101, -0.0895534, -0.156863, 0.0582078, 0.0741969, -0.375783, -0.236497, -0.0644915, -0.0387569, -0.408492, -0.0886481, -0.264271, -0.0284674, 0.173058, 0.346904, -0.118742, -0.146902, -0.0896714, -0.307984, -0.0625266, 0.0200391, 0.195278, -0.261046, -0.259962, -0.192034, 0.174039, 0.504065, 0.0746295, 0.381872, -0.202794, 0.532891, -0.312471, 0.247292, -0.0583629, 0.153261, 0.571802, 0.272202, -0.48133, 0.186575, -0.325727, -0.409373, 0.518212, 0.349938, -0.0139633, 0.0909647, -0.211824, 0.0377959, -0.4161, -0.132807, 845186e-8, -0.0137394, 0.419374, 0.332159, 0.0239271, -0.0634682, -0.0583656, 0.0583444, 0.359548, 0.0175062, -0.0662514, 0.362283, -0.228439, 0.230849, -0.390521, 0.22928, -0.0956919, -0.0722778, 0.0902913, 0.124759, -100336e-9, -0.0576546, -0.233608, -0.418911, 0.415803, 0.215664, 0.198289, -259277e-8, -0.207253, 0.447546, 0.0173794, -0.0396848, -4379e-6, 0.277648, -0.0517014, 0.344594, 0.287771, -0.289627, 0.0655742, -0.359488, 0.0324584, -0.242965, 0.0437883, -0.0114483, -0.222706, 0.22378, -0.33365, 0.1951, -0.0752885, -0.218708, -0.253738, -0.0573755, -0.0492447, 0.269588, -0.239273, -0.272612, 0.220581, -0.0967276, 0.219368, -0.376564, 0.119903, 0.354949, -0.0690426, 0.0984392, -0.0823094, 0.330742, -0.0895339, 0.0140426, -0.0844705, 0.0123041, 0.10428, -0.105413, 0.0211651, -0.207967, 0.0365844, -0.246567, -0.034224, -0.0127607, 0.230208, -0.30022, -0.0266229, 0.0754578, -0.128135, -0.343216, -0.133221, -581446e-8, 0.0870976, 0.0220781, -0.177311, -0.110408, -0.0444921, -0.288466, 0.164562, 0.337226, 0.134819, -0.0825555, 0.241754, 0.203345, -0.295736, -0.240139, -628116e-8, -0.126104, -0.0725676, 0.039864, 0.564072, 0.125324, -0.0798962, 0.515996, 0.105955, 0.16748, -0.0889024, -583229e-8, 0.0459076, -0.134923, 0.336091, -0.0168934, 0.0656562, 0.44817, -0.200988, -0.759034, 0.256595, 0.426997, -0.18606, -0.050306, 0.26102, 0.453924, -0.251368, -0.208899, 0.14717, -0.0491236, 0.0332724, 0.225213, 0.0574611, -0.319889, 0.0173035, -0.343647, -0.258581, -0.154858, 0.190744, 0.152316, 0.0822098, 0.125693, 0.0566825, 0.307639, -0.535042, -0.178908, -0.0957629, 0.0342208, -0.18244, -0.127304, -0.0968828, -0.163616, 0.102698, 0.155279, 0.0900596, -0.612135, 0.227796, 0.694718, 0.118099, -0.0740193, 0.195038, 441439e-8, -0.318175, 0.486455, 0.0640235, -508929e-8, -0.036619, -0.140942, 0.137882, -0.0396058, 0.102105, -0.371349, 0.218235, 0.120765, 0.0201989, -0.0104219, -0.327378, -0.104373, -0.178943, 0.0789906, -0.0105716, -0.186962, 0.13438, -0.260988, -0.170364, -0.121078, -0.307394, -0.334112, 0.0184427, 0.10353, -0.142346, 0.0318463, 0.152738, 0.0881642, -0.439452, 0.127427, 0.327576, -0.0325123, -0.78822, 0.139294, 0.585414, 0.209414, -0.0484666, 0.35674, 0.181934, -0.116678, 0.0917315, 0.0537946, 0.193105, 0.102518, -0.11566, -0.0649865, 0.483218, 0.058823, 781844e-8, 0.0409253, 0.385855, -0.0760037, -0.355769, -0.67009, -0.378387, -0.295636, -0.505369, -0.53881, 0.0551795, 0.0173136, -0.239149, 0.411969, 0.0595165, -0.0194606, -0.0971401, 0.0534538, -0.0415235, -0.139497, 0.307476, -0.232241, 0.104253, -0.240433, 0.336249, 0.0398253, -0.270834, 0.0480474, -0.154096, -0.348371, 0.400049, -0.083394, 0.0684546, 0.515495, -0.13989, -0.064186, -0.0102548, -0.876674, -0.0127441, 0.417484, 0.0127985, -0.0489626, -0.228496, 0.035853, -0.324906, 0.224456, 0.28814, -0.0223018, -0.234673, -0.196711, 0.0404097, 0.186157, -0.0958908, 0.111681, -0.198917, 0.455898, -0.277684, 0.13428, -0.0120597, 0.219308, 0.465666, 0.0972134, -0.313229, 0.0746356, -0.316097, -0.201773, 0.63996, 0.366799, 0.165429, 0.0584313, -0.238746, 0.2529, -0.0980999, -0.340743, 0.079959, 0.472158, 0.404019, 0.0935561, 0.0624129, 0.010397, -0.838526, -0.01451, 0.0643787, 0.208577, 0.334613, 0.413418, 0.319358, -0.366139, 0.153303, -0.03142, -0.162235, -0.677233, -0.114314, 0.152865, 0.365508, -0.0216533, -0.237054, 0.265974, -307922e-9, -0.109339, 980777e-8, -0.439825, -0.0216237, 0.0357689, -0.465791, -0.41102, -0.359981, -0.271626, -0.106156, 0.175538, 0.401751, 0.0356165, -0.636619, 0.270202, 0.628977, 0.155762, 0.163312, 0.482185, 0.216294, -0.0665767, 0.121881, 0.286394, -0.0192654, -0.440662, 0.29207, 0.502295, 0.260018, -0.0761496, -0.109399, -0.214668, 0.0120197, -0.138815, -0.0551257, -0.196337, -0.271321, 0.0504119, -0.537899, -0.527933, 0.197139, -0.213339, -0.53922, -0.195666, -0.171784, 0.264601, 0.249638, 0.1664, -0.05007, -0.0270322, -0.168771, 0.039518, 0.125113, -96575e-7, 0.114906, -0.0583857, 0.0691818, 0.320475, 0.303227, -0.0318878, -0.0567217, -0.0878057, 0.24625, -0.317792, -0.0948799, 0.0560893, -0.0131737, 0.0194654, -0.215074, -0.135148, 390173e-8, -0.0385221, 0.0127831, -0.330244, 0.132386, 0.0980243, 0.172124, -0.0834619, -0.0609037, -0.128942, -0.0745443, -0.0418919, 0.0476055, 0.0974841, 0.157849, 0.294688, -0.108306, 0.112503, -0.0450659, -0.0272214, -0.0904087, 0.273475, -0.0200029, 0.0351535, 0.0770347, -0.0444508, 0.204276, -811998e-8, 0.122191, -0.0691496, -0.0456485, 0.0408069, 0.0509599, 0.123286, -0.141384, -0.0514128, 0.0248233, -0.0456935, 0.0802027, -0.203643, 0.0443222, -0.160534, -0.0221792, 0.174386, 0.0542282, -0.0936041, 0.196309, 0.253254, -0.240408, 0.203125, -0.26689, 0.0221236, -727421e-8, 0.113728, -0.224763, -809719e-8, -0.0489783, 0.0387577, -0.0376244, 0.203258, 0.274387, -0.194715, -0.0284544, -0.0193139, -0.115411, -0.200278, -0.105496, -0.0496537, -0.0718119, 0.0428078, 0.029088, -0.0599878, -0.174196, 679137e-8, -0.0940166, -0.068165, -0.249663, -0.193849, -0.0718753, 0.0416899, -375501e-8, 0.105873, -0.0746491, -0.347994, -0.0493885, 0.15066, 0.24957, 0.105826, 0.140449, -0.357371, 0.0244897, -0.211331, -0.0468321, 0.114518, 0.150743, 0.0846124, -0.197069, 0.180366, 0.257662, -0.291455, -0.269233, 0.100398, -0.0963395, -0.0843879, -0.0470178, 0.129094, -0.0748112, 0.0829427, 0.114431, 0.457232, -0.191378, -0.295271, -0.0479821, 0.0850908, 392225e-8, 0.595441, 0.297056, -0.102272, -0.24327, 0.372273, 0.151709, -0.292756, 0.395207, 0.0369645, -0.089472, -0.129574, -0.0376734, -0.116984, -0.0579031, -0.0542946, 0.0332205, 0.598507, 0.108264, -0.142184, -0.0151036, -0.13594, -0.196372, 0.0225137, -0.141936, -0.0769911, -897496e-8, 0.073729, -0.0386494, -0.0137984, 0.0744931, -0.024009, -0.0476134, -0.437996, -0.23238, 0.226121, -0.0663011, -0.258396, -0.127883, 0.40559, -0.304063, -0.108304, -0.222036, 0.0120822, 0.164799, -0.0950218, 0.0674475, -0.0297548, 0.142171, 588728e-8, -0.275389, 0.0645716, 0.0769178, -0.175789, 0.0362841, -0.0363585, -0.386733, 0.0558282, 0.0697087, -0.184904, 0.153968, 0.188809, -0.0431413, -143425e-8, -0.0604606, -0.362102, -0.440607, 0.208034, 0.111936, -0.0325753, -0.149665, 0.519358, -0.411273, -0.138791, 0.198354, -0.0995421, 0.350145, 0.192961, -0.15893, 0.0839291, 0.0276535, -0.253416, -0.14092, -0.0186982, -45772e-7, 0.011467, 0.0510595, -0.163449, 0.0274981, 0.0718322, 0.202395, 0.250056, 0.0283367, 0.101346, 0.13925, 0.0703222, 0.0663291, 0.100483, 0.242689, -0.0846318, -0.190934, 0.0698185, 0.325533, -0.159819, 0.106613, 0.429709, 0.172865, -0.388066, -0.152758, 0.107486, -294075e-8, 0.0106804, -0.106357, 0.104171, -630018e-9, -859102e-8, -0.110717, 0.176782, 0.218844, 0.0467703, -0.112946, 0.0641629, -0.245817, -0.164764, -0.0192301, -0.105287, 0.0955053, 0.12989, 0.0755449, 0.131905, 0.132264, -0.0925709, 0.0868565, -0.191292, 0.211085, -0.011666, -0.295313, -0.171954, -0.0302793, 0.0918219, 0.0671555, -0.284888, 0.108771, 0.178471, 0.110754, -0.156661, -0.0271046, 0.109795, 0.0799499, 0.0122305, -0.0185385, 0.055556, -0.0282912, 0.186633, 0.298672, 0.131143, 0.0277368, 0.160097, -0.0991609, 0.128486, -0.144106, -0.283966, -0.21654, 0.0537177, -0.0526229, 0.0301213, 0.0102524, -91824e-7, -0.160558, -0.102328, 0.264809, -0.244188, -0.143704, 83447e-7, -0.304888, -0.207962, 0.159187, -0.0382295, 0.0334297, -0.211295, -0.0931793, 0.0720818, 0.0962058, -0.074123, 0.0718915, -0.103, -0.113962, 0.0317833, -0.01581, -0.0853448, 0.0421584, 0.174427, 0.0392321, -0.440329, -0.205807, -0.0852917, 0.0754783, -0.100688, -0.121559, 0.255117, -0.565167, 0.0398973, -0.0478452, -0.113174, 0.0669163, -0.0439913, 0.0184837, -0.0903008, 0.0926363, -0.201364, -0.297653, -0.175153, -0.166226, 0.0791478, 779022e-8, -590338e-8, -0.137367, -0.018613, -0.160248, -0.0100589, -0.0514705, 0.12396, 0.09479, 0.0788506, -0.105342, -0.0978272, -0.178007, -402275e-8, -0.0590547, 0.0837356, 0.244085, 0.0545938, -0.363967, -0.200022, 0.0165901, 0.0372086, -0.0750693, -0.460882, 0.226465, 0.100494, 0.120371, -0.0916539, 0.115996, -0.178095, -0.0330466, 0.0248149, 0.078948, 0.0218127, 0.0612816, 0.131568, 0.0161258, 0.240649, -0.0587156, 0.0209961, -0.133128, -0.0365068, 0.0999212, 0.523334, 0.167123, -0.0237724, -0.0951433, -0.0586614, 0.0542219, -0.243846, 0.371629, -0.0992457, 425008e-9, 0.0182263, 0.0786314, 0.0185833, -712447e-9, -0.102783, -0.113477, 0.254262, 0.244012, -0.13867, 0.0376878, -355229e-8, -0.141661, 0.109045, 0.100813, -0.0193707, 0.140028, 0.189146, 0.0240411, -0.236513, -0.0850818, -0.126766, 0.145759, 0.109716, 0.441531, -0.14301, -395479e-8, 0.101431, -0.13367, 0.0761964, 0.452887, 0.229776, -0.100216, 0.0594936, -0.175589, 0.12561, 0.0483979, -0.0870661, 0.0384414, 0.322688, -0.0101676, 0.15781, -0.054272, -0.100226, 0.141983, -0.0738986, -0.109791, -0.0204792, -0.0113181, -0.197163, -0.199013, -0.0555188, 0.246776, 0.0225906, 645282e-9, -0.277509, -0.218764, -0.181799, -0.240157, 0.222917, 0.122103, 0.0596712, -0.420947, 0.0876124, -0.0885628, -0.067671, -0.0401664, 0.300658, 0.0305103, 0.211144, 0.0130707, -0.0778982, 0.0558369, -0.0432962, 0.125067, 0.387472, -0.261209, 0.279144, 0.196663, -0.0153614, -0.177309, -0.114576, -0.0332579, -0.0241671, 0.134727, 0.0953215, 0.391729, -0.582427, -0.120065, 0.0955765, -0.0725394, -0.0510931, -0.131403, 0.494897, -0.386952, -0.309635, -0.0634184, 0.332926, 0.419242, -0.153881, -0.155548, -0.115447, 0.149663, 0.140325, -0.461906, 0.380924, 0.0908212, 0.174994, 0.233928, 0.147414, 0.0803353, -0.0180711, -0.155047, -0.281814, 0.0739867, -0.118688, 0.184006, 0.0975051, -0.580474, 0.0288078, -0.304453, -0.0774186, -0.346532, -0.517672, 0.0589629, 0.137162, -0.27068, -0.143513, 0.416204, -0.41281, -0.0294347, -0.145141, -896831e-8, -0.0257912, -0.351326, -0.415699, -0.231251, 0.18822, -0.0531299, 0.110025, 0.122296, 0.0812395, 0.430057, -0.150794, 0.0397986, -0.338707, 0.192636, 0.13605, 0.0166719, 0.157866, -0.254788, -0.226457, -0.400158, 0.258096, 0.209535, -0.238884, 0.051308, 0.264209, -0.114441, -0.29418, -0.146667, -0.176414, -0.177156, 0.091073, -0.195537, -0.0395212, -0.296084, -0.281101, -0.0971689, 0.0500536, 0.173775, -0.111908, 0.0867299, -0.194662, 0.0533052, -0.0697101, 0.35443, 0.0448137, 0.301773, 0.0318206, -0.127492, -0.0601659, -0.0847389, 0.027983, -0.0212451, 0.264503, -0.1097, -0.226228, -0.124267, 0.0775668, 0.0993006, -0.0451506, 0.059169, -0.0619606, -201079e-8, -0.0645306, -0.331975, -0.108105, -0.183579, -0.0126922, 446384e-8, 0.0457315, 0.0247136, -0.0511709, -626998e-8, -0.147793, 0.0482286, 0.110186, -0.0582539, 0.0120675, -0.263595, 0.0574608, -0.065538, 0.0366534, 0.126119, -0.16239, -0.264118, 0.219812, 0.0284279, 0.222903, -0.104802, 0.107683, -0.0566346, 0.338698, -0.0212094, -0.158599, -0.116048, 0.25099, -0.0915635, 0.0961394, 0.143506, 0.326916, -0.0381043, -0.0971455, -0.0294985, 0.0762044, 0.0283513, 0.163804, -0.0421855, -0.116896, -0.0640552, 0.177994, -0.20271, 0.186968, -0.0510162, 0.126294, 0.112332, -0.180042, 0.206794, -0.0714967, 0.226219, 0.374607, -0.0270186, -0.407543, 0.0135687, 0.168056, -0.0644801, -0.221725, 0.211505, 0.272142, 0.103357, -0.0314755, 0.0745819, 0.371847, -0.0625445, -244089e-8, -0.0199201, 0.148819, -0.209751, 0.142199, 0.123579, -0.0735535, -948913e-8, -0.10373, -0.181658, -0.125416, 0.15692, -0.0561619, 0.0224456, -0.184361, -0.303208, 0.161828, 0.135226, -0.0447529, 0.097018, 0.372015, -0.771639, -0.0971474, -0.0202569, 0.146048, 0.0666228, -0.168436, 0.140017, -0.0742109, -0.0709259, -0.0630762, -0.376304, -0.0527071, -0.0532109, 0.19022, -0.0301944, 0.133546, 56847e-8, 0.149145, -0.152823, 0.0754178, 0.0485092, -0.0235948, 0.106158, -0.0205551, -0.0167769, -0.384071, -0.159419, -0.0278885, 0.110434, -0.246601, -0.204926, 0.35745, -0.456474, -0.177203, 0.0838346, 0.0188991, 0.136062, 0.119747, -0.0242828, -0.203082, 0.133585, 0.0106799, -0.156953, 0.158791, 0.151612, 0.101231, -0.100123, 0.1747, 0.129836, 0.0529537, 0.0175094, -0.103111, 0.128176, -0.230954, 0.149165, -0.245132, 0.0934076, 0.368427, 0.0347078, -0.110673, -0.0637566, -0.234672, 0.0680794, -0.203549, 0.0612095, -0.0617734, 817484e-8, 0.152242, -0.223893, -0.368453, -0.273456, 0.121852, -0.137791, 0.0737041, 0.204152, 0.0983142, 0.151929, -0.0804651, -0.13078, 0.091713, 0.355212, 0.134442, -0.139339, -0.0950966, 0.211999, 0.393943, -0.171082, 0.258592, -0.0855575, -0.524997, -0.0882724, 0.241626, -0.0526064, -0.39631, 0.0641926, 0.425202, -0.496166, 0.158249, -0.093329, 0.0724797, 0.13033, -0.111356, -0.287356, -0.0230896, -0.173338, -0.434942, -0.225561, 0.117585, -0.025142, 0.0780515, 0.157296, 0.196675, 0.074534, -0.152562, 234109e-8, -0.328019, -0.0113554, 0.0190826, 0.203887, -0.135706, -0.130878, -0.29689, -0.391146, -0.174421, -0.0767416, 0.0547459, 0.124385, 0.295703, -0.23683, 0.134631, 0.118766, -0.0595139, 603277e-8, -0.02468, -0.029721, 0.146494, -0.0698449, 0.0135309, -0.230974, -0.0111514, 0.107335, -0.122551, -0.0647248, -0.0819956, -0.107992, 0.0732603, 0.0351824, -0.0566717, -0.136216, 0.399336, -0.0516898, -0.0698835, -0.16356, -0.0970132, 0.129689, 0.319821, -0.013954, 0.0870932, -333391e-8, -0.104655, -0.0699465, -0.0820451, -0.187544, -0.0815806, 0.247785, 0.0802158, 0.0125407, -0.201972, 0.217085, -0.0456089, -0.150688, -0.172456, 0.0129357, 0.237233, -0.10276, 0.323852, 0.232287, -0.385095, -0.332269, -0.260635, -0.0344649, -0.174861, 0.24029, -0.0439491, 0.0357974, -0.843635, 0.0489804, -0.259961, 0.371299, 0.108172, -0.0483456, 0.143152, -0.216464, -0.149917, 0.0796607, -0.263509, 0.248709, 0.14633, 0.276834, -0.0133974, -0.149159, -0.198509, -0.371093, -0.087162, 0.105822, -0.160394, 0.0495122, -0.106301, -0.105932, 0.040205, 0.106198, -0.0683063, -0.129822, 0.193927, -0.15681, 0.127936, -0.0764893, -0.0603643, 0.129209, 0.0947936, -0.278432, -0.237666, -0.202045, -0.0813735, 0.0432704, 0.121126, 0.168919, -0.203714, 0.253216, 0.237875, 0.192041, -0.0902802, -0.171872, 0.213448, -0.0272217, 0.0509445, 0.0394579, 0.0359478, -0.257887, -872631e-8, -0.0877191, 0.297698, 0.0548497, 0.0929221, 0.218324, 0.102173, -0.0456285, -494701e-9, 0.0330374, 0.283965, -0.0599833, 0.0817023, 0.0355063, -0.250693, -0.191507, -0.229772, 0.0154899, 121377e-8, 465153e-9, 0.0820207, -0.038049, -0.0775451, -0.304114, -0.224436, 0.0794178, 0.0570093, 0.103201, -0.330422, 0.0569808, -0.169421, 0.186031, -0.109833, -0.196881, -307058e-8, 0.0638115, -0.0779037, -0.130581, -0.0163316, -0.10598, 0.0930552, 0.0988346, -0.0111177, 0.148485, -0.12075, 0.0700648, 0.241703, -0.132347, -0.295031, 0.0909069, 0.325237, -0.145461, -0.186942, -0.216703, 0.225761, 0.0526853, 948433e-8, -0.0424181, 0.291139, 0.0441635, 0.196565, -0.0618554, -0.0734824, 815513e-8, 0.0577312, -0.0602446, 0.133735, 0.0100191, 0.0247259, 0.0679215, 0.26947, -0.0593494, 0.162134, -0.0483039, 0.221902, -0.0555207, 0.225083, -0.086397, -0.233789, 0.0372999, -0.0548149, -0.188915, 591846e-8, 0.0285464, -0.0974253, 0.127135, -0.120321, -0.373497, 0.0426118, 0.0439646, -0.16987, -0.0766804], weight_hh: [-0.131843, -0.172186, -0.0112508, -0.17273, 0.0586812, -0.195129, -0.274767, -0.18417, -0.0155073, -0.155698, 0.0159446, 0.155807, 0.332493, 0.147433, -0.241332, -0.078588, -0.502317, -0.263837, -0.0536456, -0.0235078, 0.252302, 0.263713, 0.174033, 0.0289726, -0.165641, -156357e-8, -0.221453, 0.104686, 0.043114, -0.0134298, 0.256394, -0.348349, 0.059482, 0.0830289, -0.20639, -0.221599, 0.274853, 0.0519571, 0.106776, 0.0905006, 0.0816094, -0.198549, -0.0709988, 0.121901, -0.127104, 0.123858, -21864e-7, 0.150337, 0.471951, 0.103534, -0.0409876, 0.213185, 0.08605, 0.287385, -0.122521, -0.0442834, -0.066119, 0.111743, -0.169808, 0.159784, -0.0383483, -0.237634, 0.034619, 0.180643, -0.0149994, 0.100267, -0.102739, -0.265777, -0.0856828, -0.136743, 0.0685793, 0.133118, 0.174081, 0.0436284, -0.146942, -0.0742994, -0.0255075, 0.0516845, -0.135991, 0.160538, 0.313549, -0.0701588, -0.0150751, 0.118138, 0.0516501, 0.133566, -0.225947, -0.131457, 793356e-9, -0.0420277, 0.0438941, 0.138694, 0.0870663, -0.19008, 0.120721, 0.11653, -0.173063, 0.0949083, -0.164446, 0.0175186, 0.60096, 0.0626273, -0.0720607, 0.137094, -0.143384, 0.134848, -0.110785, -0.0123297, 0.0584092, 0.103274, -0.0208111, -0.20726, 0.179054, -0.448852, -0.0234297, 0.126762, 0.124607, 0.384365, 0.153092, -0.0946488, -0.0466322, 0.0414522, 0.112519, 0.0981859, -0.172398, -0.0404689, -0.0482373, -0.203208, 0.0388717, 0.041023, -0.0379778, -0.18883, 0.404935, -0.419489, -0.178425, -0.0369506, -0.105207, 0.261917, -0.505316, -0.0570476, 0.23158, 0.0601985, -0.184458, -0.487683, -0.624301, -0.257879, 0.0548634, 0.188061, 0.517138, -0.510827, -0.0417467, 0.0961703, -0.5392, -0.328958, 0.106402, -0.0309266, -0.120136, 0.0175569, 0.288709, -0.112699, 0.0498886, 0.132046, -0.12803, -0.0794813, -0.212875, 0.367426, 0.24616, 0.110631, 0.077225, 0.193343, 0.358194, 0.136004, -0.182118, 0.0926204, -0.0183447, 0.250745, 0.339924, 0.0496871, 0.131802, -0.120317, -0.0406487, 0.23656, 0.299908, -0.0905612, -0.101019, -0.0336356, -723011e-8, 0.0652702, 0.0840158, -0.118965, -0.124912, 0.0361843, -0.161274, 0.286735, 0.274649, 0.189903, -0.105395, 0.284062, -0.255508, 0.171972, -0.0984554, -0.133728, 0.102158, -0.109837, 0.397644, -0.0895353, -0.0715928, 0.238792, 1.12597, -0.143835, 0.0215388, 0.142798, -855084e-8, 0.276884, -0.198748, -0.19145, -0.0774273, -0.386424, 0.0564264, 0.0581002, 0.256295, -0.0237468, 0.175946, -0.378742, 0.178473, -0.0453265, -0.26327, -13474e-7, -0.175834, -0.096923, -0.0379389, 0.199766, -0.116875, -0.0493967, -0.20002, 0.250485, 0.121256, 0.26858, -0.0575297, -0.0876199, 0.786554, 0.0584547, -0.102979, 759094e-8, 0.173449, 0.433909, -0.347084, -0.0890504, 0.172703, -0.302479, -0.170835, 0.134746, -692009e-9, -0.180996, 0.0532762, 0.102055, 0.158724, -0.154906, -0.016926, -0.0642646, -0.216586, -0.199552, -0.0173634, 0.0706593, 0.0212031, -0.166172, -0.155356, 0.11271, 0.242848, 0.360311, -0.345788, 0.322896, 0.205406, -0.287615, 972761e-8, 0.122828, -0.0242959, 0.216957, -0.179419, 0.185179, 0.151535, -0.197373, -0.147769, 0.179717, -0.0676286, -0.0683109, 0.25467, -0.154901, 0.189054, -0.136538, 0.0878417, 0.255468, 363853e-9, 0.103687, -0.290582, 0.21436, -0.0111461, 0.0566634, -0.151402, 0.0738806, 0.206319, 0.0962364, -0.11069, 840534e-8, 0.835523, -0.315907, -0.185233, -0.0901845, -0.106609, -0.0974239, -0.0979728, -0.0858496, -0.0827603, -0.55858, 0.130991, -0.0209602, 0.113299, 0.0685019, -0.0354641, 0.296954, -0.124765, -0.170702, 0.135251, -0.0353889, -704535e-8, 0.0993995, -0.102333, 0.0209808, 0.0815831, -0.250899, -200882e-9, 0.0723087, -0.0412702, 0.141911, 0.0594015, 0.239656, 0.686207, -0.821605, 0.0955369, 0.146409, -0.08951, 0.186353, -0.167617, -0.111833, -0.122616, -0.32775, -0.0489662, -0.0974394, -0.143146, -0.0253936, -0.148517, 0.0474659, -0.013951, 898954e-8, -0.0339386, -0.184997, 0.14882, 0.0664911, -0.189014, 0.0438107, -0.0188441, 0.102073, -0.0566934, 0.184687, -0.119147, -0.042917, 0.133083, 0.039634, -0.0168255, 0.0690341, -253752e-8, 0.0465652, -0.0490336, 0.130458, 0.0679518, 0.164812, 0.18106, 0.0466881, 0.150831, -0.0397213, -0.206774, -0.01396, -0.0241234, -0.0119548, -0.189423, 0.0878947, 0.114595, 0.138188, 0.149388, 0.275969, 0.0514381, 0.311051, 0.136958, -0.152788, 0.0589068, -0.219417, 0.362049, -0.115679, -0.285623, 0.04968, 1.0611, -0.264426, 0.1639, -0.145342, -0.358298, 0.0111707, -0.0770252, 0.0337131, -0.129974, 0.0173076, 0.0146165, 0.182504, 0.0697754, 0.233186, 0.0593985, -0.141432, 0.0815577, 0.0131589, -622661e-10, -0.230635, 813298e-8, -0.310544, -0.155689, 0.159511, -0.0697436, -0.157282, -0.512215, 0.0977035, 0.123409, 983911e-8, -0.134295, -0.0360075, 0.163551, -0.244624, -0.071442, 0.070309, 0.165964, -0.22699, -0.363152, -281963e-8, 0.24913, -0.309135, 0.0896345, 0.0700158, -0.150581, -0.285406, 0.170103, 0.05083, -0.0757711, -0.0706239, 0.0639128, 0.179961, -0.10095, 0.225471, -0.153255, 0.405071, -0.0637513, -0.0548617, 0.0377472, -0.117625, -0.0370135, 0.125609, -0.428532, 0.351886, 0.765621, -0.08201, -0.237082, -0.126873, -0.206342, 0.0359974, -0.119027, 0.0672483, 0.151567, -0.457426, -0.103747, -0.0461, -0.107439, -0.0119773, 0.185928, -0.152776, 0.112483, 0.107197, 0.166605, 0.405437, -0.53688, 0.125906, 0.122665, -0.36202, -0.144608, 0.397649, 0.443201, 0.121153, 0.0660232, -0.145054, 0.189403, 0.315306, 0.218046, -0.108503, -14205e-7, -0.175101, 0.160263, 0.134982, 0.330501, -0.180492, -0.335062, -0.0423267, 0.15969, 0.0291727, 0.149549, 0.046764, -0.174902, 0.133431, 0.0757337, -0.207585, 0.0928273, -0.307007, 0.0894122, -0.0692233, 0.039582, -0.202229, 0.302101, 406922e-8, -0.0949071, 0.039531, 0.266246, 0.244869, 0.153197, -0.0387666, -1.09985, -0.172573, 0.0114026, -0.113712, 0.206394, -0.0157963, 0.271374, 0.0300727, -0.156708, -0.0174965, -0.161948, 0.240793, 0.0329063, 0.0891904, 0.629628, -0.640522, 0.128165, -0.0744239, 0.083317, -0.103884, -0.40287, -0.0382424, 0.0251974, -0.471594, 0.0628386, 0.024231, 0.0794768, 0.233023, 0.115017, 0.0464076, -0.042581, -0.127362, -0.617282, 0.660431, 0.0713085, 0.116349, 0.251325, 451496e-8, 0.0169296, -0.0879054, 0.38272, 0.0386305, 0.0295747, 0.12355, -363967e-8, -0.198225, 0.103822, -0.167852, 0.0338053, -0.0458121, 0.128388, 0.253248, 0.0434211, -0.0916714, -0.0628517, 0.311582, 0.31218, 0.028133, -0.401709, 0.0509128, 0.301639, 0.0419875, -0.20931, 0.279344, 0.41023, 0.0619764, -0.140491, -0.133115, 0.0395738, -0.486924, -0.424268, 0.159887, -0.244697, -0.585337, -0.25836, -757944e-8, 0.0234863, 0.0971107, 0.302741, -0.314099, 0.204343, -0.0976887, -0.152802, -0.168601, 0.0943479, -0.0551621, -0.087555, -0.0664494, -0.0804126, 0.0745421, 0.191115, 0.0815569, 0.140159, -194057e-8, -0.0961344, 0.0921918, -0.439187, -0.220001, -0.236098, -0.0188327, 0.12975, 0.160084, 0.0626865, 0.244483, -0.136695, -0.247303, -0.235017, 0.0825981, -0.0359337, 0.0241799, 99786e-7, -0.27347, 0.114626, 0.1614, -0.0968862, 0.16273, -0.367653, 0.0427619, -0.0356742, -0.729797, -0.232069, 0.0187686, 0.193998, -0.12783, -0.23782, 0.231126, 0.128081, 0.097076, -0.891167, 0.124968, -0.112882, -0.12752, 0.348965, 0.305211, 0.185169, 0.0134072, -0.115908, 0.0346791, 0.0876352, -0.180497, -0.172355, 0.391981, -0.824161, 0.266574, 0.199794, 0.0510556, -0.172988, 0.194384, -0.0679586, 0.244009, -0.129238, -0.0165292, 0.0647401, 0.0645371, 0.601967, 0.0995438, -0.0447088, 0.0893007, 0.213754, 0.372867, 0.667701, 0.0424735, 0.0420734, -0.183827, -0.0529661, 0.381714, 0.302972, 0.134618, -0.339487, -138283e-9, -0.0369296, 0.091889, -0.0618552, -0.0353748, -0.0601977, -0.0354505, -0.0592198, -0.142586, -0.0223411, -0.197381, 0.154168, 0.370193, -0.114131, 0.335549, 0.0996916, -0.177135, 0.496887, -0.0720402, -0.0129906, -0.0507986, 86027e-7, 0.37291, 1.29759, -0.154406, -0.260882, 998057e-8, -0.172927, 0.144563, -0.183391, 0.187444, -0.264266, 0.0152274, -0.132337, 0.346128, -0.150768, 0.0640369, -0.109453, -0.368036, -0.11294, -0.105686, 0.125653, -0.123998, 0.191753, -661293e-8, 0.0343554, 0.0506714, -0.116018, 47975e-7, 0.0221343, 0.0814568, 0.0936692, 0.0572588, 0.218081, -0.19235, 0.162927, -0.186331, 0.0836388, 0.159836, 0.129757, 0.111461, 0.231087, 0.089986, 0.0873622, -0.0603477, 0.122333, -0.0196359, 0.107029, -0.0725128, -0.216773, 0.166923, 0.179546, -0.0722126, 0.0995433, 434864e-9, -0.341164, -0.122385, 0.0874305, -0.195538, -0.118892, 0.11565, -0.12799, 0.200684, 0.0352619, -0.029658, 0.0498843, -0.0262069, -0.910922, 0.898307, 0.0659952, -0.192931, 0.0856545, -0.209528, 191317e-8, -0.0926683, 0.2492, 0.14495, 0.0987251, 0.131918, -0.137005, 0.100312, 0.142689, 0.0630386, 0.0140646, 0.116185, -0.141392, -0.062743, -0.0748151, 0.293696, -0.136, 0.160636, -0.0635644, -0.0233337, 0.0140687, -0.0568232, 0.205565, -0.0584875, -0.197004, 0.055502, 0.899826, -0.195753, -0.194977, -0.0890249, -894932e-9, 0.402783, -0.0510637, 0.0181057, 0.0406429, 647016e-8, 0.0667792, 0.276435, 0.0825279, -0.0544992, 0.0368057, -0.374281, 0.0805491, -0.119946, -0.0428233, -0.450632, 0.274783, -0.0140432, 0.03936, 0.0408695, 0.0236766, 0.0568129, -0.0870331, 0.13486, 0.270763, 0.198775, 0.0875299, 0.0815729, 0.549065, -0.434504, 0.0751563, -0.056017, -0.0350883, 0.240715, -0.150069, -0.0274151, -0.0999541, -0.049648, -0.110772, 0.0253848, 0.0317234, 0.0505178, -0.0965673, -0.0193061, 0.132841, 0.0328489, 0.0547927, -0.0611798, 176511e-9, -0.0651241, -0.051915, 0.200773, 0.133943, 0.295058, -0.0107607, -996435e-8, 0.208878, -0.0980648, -0.119238, 0.111747, 0.716304, -0.137259, 0.204714, 778473e-8, 0.091278, -0.252172, -0.271557, 0.175213, -0.0954892, 876827e-8, 915664e-8, 0.131638, 0.0147554, -0.369178, -0.0373916, -0.412527, 0.136277, -0.082963, -0.13551, -0.0635534, -0.0298954, -683684e-8, -0.129732, 0.141911, -0.15814, -0.120873, -0.0925861, -0.0829621, 0.197456, 0.121494, -0.0870416, -0.145414, 0.101375, -0.264396, 0.181299, 681971e-8, 0.129214, 0.132397, -0.0226386, 0.0689314, 0.266668, -0.332564, 0.119596, 107784e-9, 0.134171, -760373e-8, 0.228313, 0.14226, 0.0600016, -0.0620702, 0.0417284, -0.100512, -663856e-8, 0.0270782, -0.243697, -0.0522989, 0.0124601, -0.317529, 0.456298, 0.132213, 0.116773, -0.0116169, -0.0533498, 0.25952, 1.01965, -0.0235787, -0.276436, 723119e-8, 0.285752, 0.31621, -0.0265118, -0.0337905, -0.0833947, 0.11243, -0.145743, 0.229097, 0.0260461, -0.0929076, -0.265539, 0.213972, -0.0305908, -0.102777, 0.194616, -0.10066, -0.051056, 0.178242, -0.240076, 0.267855, 0.167927, -0.133608, 0.0314659, 0.0621893, 0.267137, -0.103529, 0.10719, 0.126721, -0.0109198, -0.334353, -0.193551, 0.0356129, 0.091303, -0.0582902, -0.128351, 0.0212993, 0.057993, -0.200704, 0.112412, 0.0303822, 0.0978726, 0.119365, -0.0597035, -0.0387789, 0.157349, -0.0921398, 0.039075, -0.142064, -0.117331, -0.127466, 0.13983, -0.135376, 0.361015, -0.0429554, 0.1335, 0.022493, 0.180222, -0.0576259, -0.18821, -0.0447042, 0.135522, 0.112123, 0.0401445, -0.224474, 0.0681654, -0.181113, -0.0368338, 0.0612623, -0.247819, -0.0438736, -0.108234, 0.257659, -0.251006, -0.271327, -0.215068, -0.136266, -0.0147092, 0.0319503, 0.111712, -0.0468081, -0.166684, 0.0765759, 0.0374345, -0.0105565, 0.159928, 0.224204, 0.228718, 605418e-8, -0.0688812, -0.0909452, -0.390892, -0.136071, -0.0470113, 0.201448, 0.161059, -0.0607904, -0.750965, 0.368528, 0.136694, 0.060614, 0.409381, -0.28649, 0.277837, -0.0252486, 0.067023, 0.112766, -0.372436, 0.2708, 0.173366, 0.0856451, 0.0437886, -0.138151, -0.306882, 0.0646039, -0.116461, -0.217633, 0.156212, -0.234841, 0.1171, 0.0364279, 0.0216607, -0.0195246, 0.251591, 0.206137, -0.239824, 0.310576, -0.107905, -0.142682, 0.121778, -204423e-8, 0.135653, -0.0339139, 0.507118, 0.0364044, -0.18884, 0.166397, 318119e-8, 0.0956582, 0.0153916, -0.0250418, 0.116023, -0.107512, -0.0150461, -0.115202, -0.381779, 0.351826, 0.214392, -0.28629, -0.105311, -0.115687, 0.209137, 0.285547, -0.0190533, 0.402008, 0.142109, 0.202607, 0.221457, 0.619848, 0.0537833, -0.17079, -0.0800716, 0.261063, 0.241251, 0.154014, 0.428446, -556681e-8, -0.202799, 0.178353, -0.012288, -0.155521, 0.251192, 0.0546245, 0.333141, -0.0136508, -0.193462, -0.811051, -0.499643, 0.109711, 0.310606, -0.669608, -0.0773936, -0.295501, 0.221384, 0.199707, -0.354082, 0.0615293, -0.167274, 0.410311, -0.040433, 0.307182, 0.124505, -0.288299, -0.275572, -0.433008, 0.110952, 0.161578, 0.53306, 0.0253627, -0.145683, -0.143005, -0.160378, -0.0647838, -952285e-8, 0.230308, -0.0905607, 0.244769, 0.308922, 0.197359, -0.203941, 0.0208003, 0.357368, -0.291465, -0.316146, 0.24577, 0.170288, -0.291264, -0.0366895, -0.290147, -0.173186, 0.295415, 0.421902, -0.363007, 0.222717, 0.416331, -0.10229, 0.285161, 0.244213, -0.327406, 962984e-8, 0.0255161, 0.304538, -0.467594, 0.378758, 0.102635, -0.450701, 0.359235, -0.0403494, -0.146799, 0.123344, -0.172702, 0.045548, 0.347266, 0.129003, -0.0976662, -0.115002, 0.104283, 0.26616, -0.0746128, -0.0975364, 0.407524, -0.165637, 0.478915, 0.346501, -0.187248, 0.0332164, 0.163757, -0.0417107, 0.103057, 0.0766188, -0.0877897, -0.252537, -0.343748, 0.0463842, 0.0902496, -0.151147, 0.207542, 0.0201635, -0.152274, -0.127381, 0.159703, 0.287197, 0.0109595, -0.0521588, 0.132437, 0.450793, -0.135164, -0.166378, 0.318668, 0.0165208, -0.271972, -0.255387, -0.220224, -0.0822865, 0.381576, -0.141608, -0.207947, 0.576188, 0.220345, -0.222976, 0.38988, 0.163875, -0.193521, 0.0514471, 0.166152, 0.466197, -0.294019, 0.340748, 0.598089, 0.0203288, 0.549362, 0.169848, -840724e-8, -0.065793, -0.15271, -0.0511785, 0.338525, 0.494405, 0.122747, -0.0274981, -0.155045, 0.169546, 0.106317, -0.130605, 0.0346764, -0.196085, 0.285078, 1.34794, 0.211318, -0.225244, -0.019951, -0.29479, 0.548276, -0.0349578, -0.101824, 0.0906276, 0.0297752, -0.129912, -0.0789273, -0.0411026, 0.0121841, -0.0539715, 0.299918, 0.144565, -0.079719, 0.0901063, 0.0977132, 0.28223, 0.0281777, -0.56172, 0.568764, 0.138937, -0.297875, -0.140286, -0.0267442, 0.12575, 0.181933, 0.160255, -0.0553139, 1.18356, -0.230324, -0.0101351, -0.159455, 0.0505015, -0.523622, -0.504664, 0.0921829, -0.245735, -0.215029, -0.291323, 0.0743591, 0.0252681, -0.209526, 0.212491, -0.30905, 0.139304, 0.0200878, 0.0298504, 0.057653, -0.166636, 0.0910956, 0.143523, -0.307792, -0.0131226, -0.18336, 0.423153, -0.030021, -0.36026, 0.215067, 0.452213, 0.146665, 0.606263, 0.48667, -0.0757846, -0.445388, -0.278918, -0.0455585, 0.255755, 0.139368, 0.543058, 0.319906, -0.0284537, -0.121146, -0.0366661, -0.266007, -0.257041, 0.289981, -0.269839, 0.0209899, 896497e-8, 0.525719, -0.140596, 0.630535, 0.019241, -0.584122, -0.599041, 0.151432, 0.504937, -0.16688, -0.0457171, 0.0988886, -0.153932, 0.664443, 0.0260392, -0.0523055, 0.225556, 0.207189, -0.248368, 0.223453, 0.23212, -0.011184, 0.200827, -0.193443, 0.0501377, -0.300342, 0.0789812, 0.502877, -0.31661, 0.459898, 0.119267, -0.423224, -0.429691, -0.0459931, -0.140885, 0.240337, 0.14179, 0.0414068, 0.117341, -0.096458, 0.332196, 0.347487, -0.32727, 0.0427091, 0.094405, -0.11012, -0.166155, 0.36781, -0.20883, -0.216382, -0.163384, 0.279962, 0.176147, 0.368811, 0.436023, 0.422335, -0.17973, 0.389506, -0.308977, -0.198232, 0.108904, 0.108987, -0.104971, 0.138824, -767045e-8, 0.317683, -0.400391, 0.0734161, -0.180595, -0.0647395, -0.0608379, 0.101892, 0.310425, -0.216563, 0.170378, -0.361212, -0.223672, 0.350105, -477592e-8, -0.17833, 0.287142, 0.0946789, -0.128218, 0.207956, -0.140888, -0.0678413, -0.148102, -0.339881, 0.029197, -0.226082, 0.147328, 0.476209, -0.10705, 0.287563, 0.0196154, -0.0585117, -0.166098, -0.224568, -0.256895, 0.0847581, 0.236311, -0.381404, -0.0220327, -0.209809, -0.100135, 0.0188087, -0.231794, 0.491791, 0.240234, 0.0488437, -0.798232, -0.0205313, 0.0339275, -0.12502, -0.141584, 0.259957, 0.354962, 0.133213, 0.0567647, 0.194419, 0.0560407, 0.173516, -0.0874248, -0.0103553, -0.0424129, 0.351169, -0.174854, 0.350354, 0.448796, 0.691729, -0.245402, 0.019953, 0.36917, -0.106195, -0.558535, 0.519818, 0.162314, -0.242763, -0.263258, -0.78098, 0.207318, 0.167068, 0.230039, -0.218559, 0.610745, 0.280996, -0.0151719, -0.134931, 0.156197, -0.212003, -0.192459, 0.370272, 0.453628, -1.18986, 0.464257, 0.348921, -1.15147, 1.65221, -0.542, 0.389563, 0.578118, 0.325475, -358201e-8, 0.108942, 0.10882, -0.141401, -0.430617, 0.146291, -0.022478, -0.457509, -0.193352, -0.285252, 0.0833231, 0.140716, 0.355989, -0.688415, 0.252724, 0.485569, -0.40237, 0.0666488, 0.0326182, -0.301393, 0.078286, 0.0638767, 0.361307, -0.686348, 0.463647, 0.220171, -0.417377, 0.599547, 0.313381, -0.216462, -0.602543, -0.190592, 0.243113, -0.169448, -0.483293, 0.438429, 0.48281, -0.321812, -0.215552, 0.346988, 0.526429, 0.428493, -0.645245, 0.015749, 1.02074, -0.112458, -0.380233, -0.157475, 0.242994, -0.0328166, 863308e-8, 0.36222, 0.04222, -0.636536, -0.585264, 0.508493, -0.563216, 0.0244439, 0.608031, -0.287059, 0.338275, -0.127842, 0.0345625, 0.0238025, 0.159282, -0.237603, -0.0720005, -0.107934, 0.0921134, -0.0491275, -654729e-8, 416875e-8, 0.122252, -0.148034, 0.413066, 0.0151649, 0.322583, -0.592748, 0.0295913, 0.0310935, 0.229081, -0.330649, 0.0224906, -0.188627, -0.462175, 0.178756, -0.0216876, 0.0816984, 0.0940371, 0.0551001, -475778e-8, -0.0649481, 0.0443103, -0.181568, -0.225422, 0.0960711, -0.244489, -0.134647, 0.0862407, -0.162321, 0.0462271, -0.302, -0.0133402, -0.0267403, -0.24186, 0.0967394, 0.23701, 0.218987, 0.432733, 0.425596, -0.091173, -0.127057, -0.241667, -0.0179385, 685809e-8, 0.230257, 0.288091, 0.186702, 0.0271412, 0.0709156, -0.0332683, -0.0647984, -0.14069, 0.278683, 0.288602, 0.211332, -0.102337, -0.18816, -0.767771, 0.0462735, -0.281667, -0.476438, 0.286051, 0.158696, 0.114842, -0.152186, -0.0691959, -0.134436, 0.259531, 0.311056, 518305e-8, 0.182194, 0.17725, -0.139235, -0.493171, 0.218233, 0.265171, -0.0901371, 0.0613149, 0.170102, -0.0859832, -0.290095, 0.0523419, 0.188292, -0.274674, 0.255484, -0.336611, 0.342318, 0.413037, 0.561289, 0.0808052, -0.0882137, -0.0155993, -0.147887, -0.433099, 0.315807, -0.0176061, -0.404123, -0.272125, -0.381147, 0.293202, 0.107818, 0.526888, -0.497622, 0.23834, 0.305226, -0.146405, -0.1224, -0.137731, -0.3802, -0.258781, 0.0407753, 0.458907, -0.267416, 0.304226, 0.196022, -0.108358, 0.0739731, 0.0565452, 0.172663, 0.0866411, 0.712815, -0.0798478, 0.343604, 0.0387353, -0.123997, -0.57015, -0.343968, 0.426458, -840251e-8, -0.446479, -0.0138138, -0.0636707, 0.484385, 0.537621, -0.273056, -0.151388, 0.0255039, -0.117847, 0.374235, 0.0623657, -0.35542, 0.27852, 993031e-8, 0.190832, -0.0884751, 0.136695, 0.165009, -0.218566, 0.674745, -0.261182, 0.264911, 0.138303, 0.514044, -0.123285, 0.465654, 0.292722, -0.0452429, -0.624329, -0.237834, 0.39509, -0.127384, -0.483555, -0.177015, 0.0414826, 0.356762, 0.413072, -0.125389, -0.102144, 0.357799, -0.184414, 0.242144, 0.269787, -0.251643, 0.125892, 0.319681, 0.247915, -0.0628312, 0.294054, 0.143918, -0.340047, 0.327182, 0.075937, -0.129645, -0.224622, -0.370565, -0.318135, 0.243755, 0.28935, -0.241029, -0.182011, 0.290329, 0.469247, -0.0290252, -0.51789, 0.0828521, 0.428279, 0.362769, -0.551587, 0.20899, 0.124365, -0.080979, -0.0440705, 0.238267, 0.684096, 0.284502, 0.0331797, 0.656398, 0.128802, -0.224464, -0.147104, 0.3815, -0.15, 0.27035, -0.122979, -0.0160418, 0.159192, 0.628066, -0.165311, -0.190177, -0.177409, -0.0789897, -0.185629, -0.0584517, 0.354657, -0.330383, -0.289072, -0.0737231, 0.0790081, 0.381152, 0.582702, -0.244703, 0.192336, 0.0926448, -0.113127, 0.171134, -0.296598, -0.257849, -0.180813, 0.023808, 0.0638947, -0.226997, 0.0257806, -0.0660619, 0.0816765, 0.0420013, -0.0469375, 0.311577, 0.193318, 0.528612, -0.110019, 0.0860545, 0.107038, -0.393379, -0.406768, 0.0701606, 0.0303587, -0.369415, -0.218557, -0.28654, 0.192095, 0.0196655, -0.188506, -0.242944, 0.164167, 0.352175, -0.220974, 0.183067, 0.17141, -0.316068, -0.39199, 0.0503157, 0.262489, -0.210273, 0.234878, 0.192932, -0.293624, 0.861474, 0.393286, 0.085849, 0.0130891, -0.359037, -0.261298, 0.17706, 0.0835008, -0.705016, 0.0666891, -0.320991, 0.543279, -0.0183093, -0.291214, 0.429558, 0.308624, 0.328792, 0.140345, 0.178896, 0.168463, -0.581119, -0.146735, 0.240851, 0.0813069, 0.050538, 0.265577, 0.269874, -0.0313133, 0.0295773, 0.0110934, 0.265315, -0.294174, 0.352005, -0.0928876, 0.186646, 0.165144, 0.0676287, 0.209458, -0.40928, -0.363576, 0.358969, 0.058127, -0.295511, -0.576412, -0.124648, 0.40369, -0.154555, -0.356072, 0.0259602, 1.94056, -0.202625, -0.301611, -0.0246387, 0.160848, -0.372114, -0.416926, -0.277584, -0.287671, -0.324652, 0.0107529, 0.161238, 0.0916655, -0.389345, -0.093728, -0.372745, -0.112876, -0.162097, -0.201052, -0.25051, -450707e-8, -0.0865167, 0.304046, -0.261631, 0.0749184, 0.0288759, 0.291443, 0.0422881, -0.348605, 0.358321, 0.350379, -0.0749645, -0.248605, 0.28965, -0.0412691, -0.171106, -0.249917, 0.26462, 0.486592, 0.353806, 0.237299, 0.426477, -0.0826727, -0.0853574, -0.268747, 0.219987, 0.0972726, -0.0233234, -0.340464, 0.324808, 0.337831, 0.220297, 0.447185, 0.0569689, 0.139304, 0.158672, -0.220144, 0.182755, 0.03697, -0.462566, -0.0771045, -0.25757, 0.186096, -0.0565659, 0.483926, -0.467962, 0.0981299, 0.157441, -0.018304, -0.046991, -0.0276514, -0.377854, -0.330539, 0.0177175, 0.36879, -0.562881, 0.183083, -0.039662, -0.245615, 0.0677385, 0.153805, -887189e-8, 0.2494, -0.118705, -0.0230316, -0.206592, -0.316915, 0.41658, 0.0201456, -0.112967, -0.418963, -0.190601, 0.621518, 0.146739, -0.421732, 0.195111, -0.405362, -0.156318, -0.136574, 0.0551595, 0.158635, -592621e-8, -0.767146, -0.274326, -0.0890084, -0.757402, -0.148535, 0.360373, 0.117102, 0.0875559, 0.243269, -0.631909, -531038e-8, 0.2751, 0.211943, 0.14806, 0.0369222, -0.157446, -0.0933929, 0.297619, -0.137565, -0.0600862, -0.178448, -0.204237, 0.298514, -308044e-8, -0.378118, 0.142018, 1.5587, -0.427525, 0.0237234, 0.113631, -0.214507, 0.0424697, -0.47967, -0.0469914, -0.0624183, -0.615564, -0.1051, 0.242098, 0.0102419, 169456e-8, 0.126953, -0.360838, 0.24297, -0.264712, -0.109726, -0.576102, 0.119332, -0.115797, 0.0365836, -0.0446869, 0.123019, -0.0794039, -0.177623, 0.137425, 0.1192, 0.200393, -110663e-8, 0.255973, 0.145646, -0.088931, -0.164275, -0.168116, 0.18529, 0.553945, -0.165856, 0.228281, 0.027217, -0.344769, -0.346927, -0.0804926, 548678e-8, 0.0210357, -0.152229, -0.151834, -0.0526732, -0.028288, -0.076132, 0.242384, -0.201857, -0.0350716, 0.109605, -0.0542329, 0.100791, -727296e-9, 0.0627482, 0.0621713, -0.151065, -0.168621, 0.0845239, 0.143018, -0.0428186, 0.225275, 0.201672, 0.0228154, -0.267274, -0.0351189, -0.288043, -0.242428, 0.225698, -0.0431809, -0.132835, 0.0983766, 0.0719541, -0.0371635, 0.127375, 0.136635, -0.0870289, 0.207198, 0.206493, 0.156181, -0.133189, -0.0250538, 0.132238, -0.136955, -0.164744, -0.0838054, -0.074604, -0.0941967, -0.124985, -0.269439, -0.0160014, -0.0179475, -0.163599, 0.0643597, 0.197872, 0.111006, 0.0808813, -0.146594, -0.0212154, -0.0938778, -0.040511, 0.0488726, 0.228398, 296323e-8, -0.0347945, 0.129429, -0.0498444, 0.0411419, -0.0315797, 0.226019, -979027e-8, 0.243613, -0.514043, 0.151571, -0.0202796, -0.162704, -0.102139, 0.0471844, 0.161273, -0.015641, -0.127918, -0.0360699, -0.168743, 0.235675, 0.168782, 0.297292, 0.110746, -0.287879, -0.068925, -0.422868, -0.013146, -0.182791, 0.37218, 0.045816, -0.0867193, -0.20277, 0.164167, -954686e-8, 763979e-8, 0.0510974, -0.171365, 0.0222055, -0.118128, -0.126996, 0.224627, 0.144438, 0.189287, 0.098337, 0.0440259, -0.118754, 0.168201, 0.171366, -0.320455, 0.132674, 0.289247, 0.143463, 0.505305, -0.506625, -0.0114749, 0.0207936, 0.0616149, 0.163778, 0.40823, 0.0196612, -0.309154, 0.0187569, 0.122682, -0.156891, 0.0621027, 0.0102756, -0.160847, -0.102255, -0.141493, 0.0825045, -0.0660433, 0.0933574, -0.0934878, 0.0413692, 0.263109, 0.268991, -0.205022, 0.143212, -0.105653, 0.0584412, -0.168467, -0.250733, -0.0452993, 0.210419, 0.129368, -0.0410523, 0.0441442, -0.057411, -0.113184, 0.0377268, -0.119978, -0.0483564, 0.165262, 0.198006, -0.0206177, -0.281808, 0.10153, 0.0715478, 0.187016, 0.226663, -0.143128, 0.235009, 0.145976, 0.31382, 0.0751074, -0.111078, 0.1951, -0.384042, -0.191474, 0.111811, -0.0514543, -0.018604, -0.132566, -0.110364, 0.105416, -0.205341, -0.979576, 0.0175102, 0.0454047, -0.0896369, 0.0611565, -0.452136, 0.0562338, -0.115682, -0.129563, 0.192034, -0.0300008, -0.0653694, -0.0307732, 0.122098, -0.160374, 0.191784, 437886e-8, -0.212586, -0.0412134, -0.0646964, 0.150038, 0.153975, -0.0455095, 0.147712, -0.0871693, -0.0470741, -0.112968, 0.222032, 0.0853757, 0.0811555, 0.184982, -0.0975535, 1.22143, 0.174756, -0.30672, 0.0361033, 0.0968744, -0.199697, -0.105541, -0.105391, -0.27789, 0.04559, 0.135147, -0.138581, 0.025735, -0.286172, 0.0900843, 0.114799, -0.173713, -0.127609, -0.159212, -0.189157, 0.236116, -0.279858, -0.156952, -0.137311, 0.108105, -0.287107, -0.20365, 499912e-8, -0.143809, 0.209801, -0.115752, -0.161346, -496882e-8, -0.216329, -0.186009, 0.206165, -918435e-9, -0.0876746, -0.0605709, -0.122432, -0.488853, 627271e-8, 0.172612, 0.0170947, -0.0909756, 0.0438314, -0.116403, -0.127258, -0.0892371, 0.153728, 0.0839068, -0.192839, -0.236558, -0.111412, -0.129936, -0.235499, 0.270999, 0.0536348, 0.0635437, -0.174891, 0.0550331, 0.147735, -0.147754, -0.151184, -0.903627, -0.149352, 0.180193, -0.182704, -0.217561, 0.137138, 0.0451314, -0.109802, 0.273401, -0.0498891, 0.128434, -0.098441, -0.144255, 0.243138, 0.13734, -0.208589, 0.0236112, 0.191826, -0.0334473, 0.211674, -0.0339127, 0.0895949, -0.0619382, 0.0222636, 0.0267748, -0.0236635, -0.0930611, -0.114234, -0.19961, -0.217847, 0.103489, 0.0544108, 0.0677931, 0.353655, 0.339517, 0.0883323, -0.05528, 0.126558, -0.13236, -0.0139884, 0.20942, 0.261283, -612873e-8, -0.207755, 0.216124, 0.0398652, 0.0662441, 0.186802, 0.0960169, -0.185714, -0.179111, -0.103886, -0.0732745, 0.0304441, -0.0425538, -0.0236745, 0.119065, 0.0647198, 0.0397503, 0.20138, -0.0403791, 0.128464, 0.0911473, -0.0283503, 0.173643, 0.111354, 0.083073, -0.088107, 0.0223318, 0.225591, -0.0508811, 0.0920172, -0.112395, -0.108616, -0.0995324, 0.164363, -0.152627, -0.142543, 0.0465972, 0.0135943, 0.168534, -0.208461, -0.137709, -0.0374574, 0.0737843, -0.199735, -0.376699, 0.357994, -0.0303346, -0.235465, -0.128553, -0.0851068, 0.179542, 0.231858, -0.300163, 0.119362, 0.34806, -0.208104, -0.160507, 0.0311073, -0.214204, 0.117889, -0.292302, 0.0605634, 0.112988, -0.154731, 0.0484282, 0.134176, -0.152122, 0.0408337, 0.13405, 0.059174, 0.095966, -0.0199869, -0.150741, -0.247745, 0.190381, -0.294645, -0.253787, 0.0669604, -0.0893509, -0.0275502, -0.264538, 0.136263, 0.344287, 0.16353, -0.141039, -0.144811, 0.0563149, -0.216186, 0.102333, 0.01172, 0.0657713, 0.0356555, -0.250647, -0.0716706, 0.193743, -0.50852, -0.0216063, -258384e-8, 0.0294644, -0.0697007, 0.0212503, 0.0170885, -0.214328, 0.202924, 0.179769, -0.0643048, 0.188997, -0.080791, 0.206043, -0.421498, -0.295506, -429861e-10, -0.242187, -0.0251999, 0.110791, -0.0736226, 0.187994, -0.243877, -0.557024, 0.084132, -252711e-8, -0.040961, -0.0435699, -0.0392183, 0.0888803, -0.132812, 490073e-8, 0.110225, 0.0385722, -0.19633, 0.229568, 0.131095, -0.233665, 0.190498, -0.210176, 0.263206, 0.212369, -0.258396, 0.179419, 0.22559, -0.034914, 0.320497, 0.0521887, -0.103979, 0.0333483, -0.0504432, 0.0515323, -786114e-8, -0.132612, 0.267766, 0.371827, 0.0868463, -0.014908, 0.0973091, -0.41454, 0.401955, -0.175124, -0.0922216, 0.608282, -0.183742, 0.0371922, -0.37762, 0.142453, 0.192414, 0.0721782, 0.0970939, -0.124212, 0.327209, 0.307346, 0.391199, 0.187687, -0.017946, 0.0923883, 0.0489701, -0.124292, -0.180465, 0.0690881, -0.287229, -0.0844528, -0.313193, -0.255529, -372981e-8, 0.560787, -0.0818518, 0.0170078, 0.348057, -0.112027, -0.0173492, -0.282829, -0.324601, 0.0846009, 0.114114, -713386e-8, -0.0987181, 0.274089, 0.267623, -0.397137, 0.465511, 0.393484, -0.250202, 0.0598265, -0.161002, -0.471814, -0.19265, -0.188917, -0.0210528, 0.0637948, -0.194891, -0.143165, 0.136798, 0.0767228, 0.174754, -0.13353, 0.248211, -0.0335437, 0.262214, -0.0474154, -0.255727, -0.0289363, -0.364505, -0.320719, 269849e-8, 0.546175, -0.468023, -0.0389304, 0.174096, 0.0654437, 0.0498963, 0.127124, -0.0122768, -0.203886, -0.0761518, -50842e-7, 0.136068, -0.201541, -0.112095, -0.128875, -0.107269, 0.090511, 0.202947, -0.0975221, 0.0209716, 0.060016, -0.071167, 0.0154486, -0.135046, -0.6147, -0.142091, 0.0909683, -0.0311278, -0.167415, 0.0784326, 0.0885164, 0.111627, 0.199435, -0.104665, -0.0613424, -0.0574481, -480549e-8, 0.0529986, 0.195578, -0.314139, -0.100849, 0.192491, -0.0750741, 0.327453, 0.0918258, -0.112576, -0.11919, 0.305024, -0.143619, 0.0929152, 0.0413959, -0.0495496, 0.0472574, -0.200554, 406531e-8, -0.191859, 707198e-8, 0.315735, 0.0509493, 0.23376, 0.0899589, 241326e-8, -0.0487782, -0.246779, -0.0819714, 0.210419, 0.265296, 0.145109, -0.0590061, 0.173911, 0.141853, 0.1077, 0.315596, -0.255922, -0.329784, 0.188876, -0.315498, 0.214557, 0.211799, 0.0940809, 0.0166202, -0.294008, 0.369334, 0.204664, -0.466517, 0.232546, 0.0976811, 0.242342, -0.470278, 0.189743, -0.348269, -0.0482794, 0.183975, 0.510048, 0.482782, 0.0328921, 0.124994, 0.257373, 0.0325766, 0.15957, -0.0471681, -0.258776, -0.455321, 0.307794, -0.403844, 0.228755, -0.0531717, 0.0714553, 0.133321, -0.0758848, 0.336872, 0.251684, -0.29726, -0.0483452, -0.338272, -0.043261, -0.143943, 0.150001, 0.253614, -0.281161, -0.304949, -0.0979669, 0.188778, 0.248589, -0.0621738, -700788e-9, 0.130218, -0.221713, 0.340175, 0.271003, 0.251502, -0.228054, -0.0109789, 0.0223497, 0.0967236, 702506e-8, -0.296048, 0.307625, 0.292207, 0.434634, 0.149153, 0.0393458, -0.0242921, -0.119894, -0.285247, 0.16978, -0.203139, -0.10154, -0.174871, -0.154518, -0.0145895, -0.185087, -0.512265, -0.0947065, 0.064846, 904291e-9, -0.0162964, -0.256202, -0.0186429, 393907e-8, -0.0814791, 0.300048, 0.214523, -0.267747, 0.269405, 0.0175549, 0.0634776, 0.252655, 0.173716, -0.192152, -752214e-8, -0.221448, -0.0374835, -94006e-7, -0.163839, 0.0614862, -0.101453, -0.0158653, 0.0121408, 0.0379563, 0.128418, 0.155083, 0.164255, -0.212579, -66319e-8, -0.0668957, -0.060224, -0.0902366, 0.20261, -43017e-7, -0.0445475, -0.0969516, 0.0282523, -0.11091, -0.156614, 0.0956233, 0.0241029, 0.101036, -0.143945, -0.181111, -0.036387, -0.20414, -0.25581, 0.13379, 0.213162, -0.290874, -0.0168587, 0.459556, 0.104704, -0.214718, -0.351464, -0.0745793, 0.180799, 0.222249, -0.254485, -0.1622, 0.222789, 0.050719, 0.0264456, 0.106912, 0.14616, -0.460668, -0.399752, -0.0999557, -0.0482045, -0.438926, -0.0726021, -0.0278146, 0.0429961, -0.128311, 0.380362, -0.0313823, -692423e-8, 0.0148597, 0.0745671, -0.0756189, 0.270296, 0.0574313, 0.211575, -0.190524, -0.0978767, 0.307933, -0.0111974, -0.0678343, -0.269103, -0.25454, 0.327708, -0.389646, -0.644303, 0.255701, 0.270344, 532658e-8, 0.148067, -0.278189, 0.118004, -0.0566815, -0.205576, 0.198084, 0.100809, -0.119981, 0.0220048, 0.102216, -0.0675732, 0.208321, -0.206278, 0.157588, 0.206848, 0.28017, -0.218923, 0.069927, -0.0650879, -0.264457, 0.135937, 0.158422, 0.143787, 0.0506856, -0.0483323, -0.0160539, -0.0904518, -0.15633, -0.238523, 0.0336364, 0.230862, -0.152286, 0.142174, -0.260768, 0.0296967, 0.0825125, -0.0904479, 0.0401697, 0.14683, -0.0867543, 0.0890353, 0.206239, 0.0238042, 0.134812, -0.0198036, 0.0394361, -545293e-8, -0.0625187, 0.126716, -0.0836595, -0.265844, 149426e-8, -0.15571, -0.255833, -0.0311536, -0.0695388, 0.173708, 0.178629, -460029e-8, -0.168772, -0.213765, -0.0439897, -0.388347, 0.105882, 0.393517, 0.018914, 0.154597, 0.114395, -0.566709, -0.0691927, -0.119461, 0.395729, 0.0267947, -0.0508649, -0.398743, -0.138284, -0.211398, 0.176522, 0.1748, -0.0501876, -0.180881, 0.292138, 0.202237, -0.0517486, -0.03672, 0.0908633, 0.231885, -0.07364, -0.115352, -0.176565, -0.0598071, -137043e-8, -0.0930758, 0.133666, 0.0582548, 0.0755986, -0.205708, 748445e-8, 0.148973, 0.023484, -0.0355215, 0.0429295, 0.205908, -0.140374, 0.0173748, 0.0335389, -0.0849409, -0.0107072, -0.11331, -0.0308686, 0.0808999, 0.0489329, -0.233158, 0.0729487, 0.131626, -0.122043, 0.104895, 0.307864, -0.182587, -0.161251, 0.0829693, -0.0229631, -0.0742743, -0.137286, -0.531442, -0.210266, 0.336907, 0.0496916, -0.253686, -0.201157, -0.166893, -0.106822, 0.034942, 0.0645273, 0.145547, -0.229178, 0.176189, 0.256677, -0.0296412, -0.140024, 0.0729749, -0.1479, 0.0861373, 0.110773, -0.0832516, -0.0861804, -0.0781626, 0.406838, 0.0749849, -0.0694926, -0.18584, -0.149253, 0.204529, 0.198487, -0.119479, 0.0905572, 0.0484055, 0.0589767, -0.0317534, -0.0910625, 0.222218, -0.261361, -0.146645, -0.135713, -0.134025, -0.319443, -0.0574819, -0.0666362, -0.104254, -0.0661341, 0.0769154, -0.269199, 0.0161994, 0.0995874, -0.0568089, 0.316482, -0.230888, -0.0921659, 0.0166942, 0.191331, -0.0136834, -0.0914167, 0.105477, -0.0458534, -0.0368697, -0.0478983, -0.227223, 0.252223, -637588e-8, 0.339539, -0.107774, 0.0413919, -0.158974, -0.081915, -0.084609, -0.196832, 0.300834, -0.223055, -0.0606109, 0.0361291, 0.128449, 0.0712651, 0.0506625, 0.0194068], bias_ih: [0.104886, 0.0191864, -0.125468, 0.0143409, -0.0994786, 0.154899, -0.110162, 0.086428, 0.161202, -0.102594, -0.118264, -0.0799202, -0.160165, -0.0944822, -0.026328, -0.0747615, 0.107143, -0.0604783, -0.107803, 0.222706, 0.144341, 0.143834, -0.016245, -0.155507, 0.189306, 0.016748, -454083e-8, 0.0370851, -0.0456435, 0.141109, -0.196154, 0.0800913, 0.081045, 0.0487063, 0.277359, 0.164563, -0.25842, 0.0176371, -0.204644, -0.0220897, -0.0309244, 0.288081, 0.0725327, 0.513403, 0.0699913, 0.142394, -0.306143, -0.382504, 0.243384, 0.0497115, 0.231767, 0.129045, -0.309777, -0.163488, -0.119457, 0.0885498, -0.337325, -23424e-7, 0.0381906, -0.137925, 0.190517, -0.1724, -0.253951, -0.202547, 0.213263, -0.114486, -0.0517126, 0.113957, 0.161298, -0.193216, -0.120742, -0.141821, -0.0993807, -0.140906, 0.0555472, 0.22222, -197546e-9, -86637e-7, -0.0205215, -0.189554, 0.153078, 0.0836917, -0.207344, 671819e-8, 0.171386, 0.151159, 0.137257, 0.16063, 0.10926, 0.0795681, 0.01742, 0.169453, -0.199367, 173521e-8, -0.135099, 0.135691], bias_hh: [0.156135, 0.256844, 0.192845, 0.210451, -0.202596, -0.109777, -0.319977, 0.201798, -703901e-8, 0.173287, 0.0444733, 0.238533, -0.204656, 0.0628545, -0.16435, -0.137162, -0.112845, 0.193345, -0.0642708, 0.11438, 0.160012, 0.218535, 0.120261, -0.0966226, 0.170362, 0.180086, -0.13766, 0.0178418, -0.137461, 180568e-8, -0.0446476, -0.0751831, -0.157125, 0.154911, 0.326038, 0.0496457, -0.0119777, -0.1415, -0.25976, 0.224683, 0.0290115, 0.214767, -0.137709, 0.404888, -0.135175, 0.0964472, -0.184746, -0.421975, 0.459155, -0.0996108, 0.0192607, 0.115351, -0.429888, -0.244161, -0.166553, 0.2614, -0.0941083, -0.25254, 0.257491, -0.0501689, 0.317101, -0.208919, -0.0221901, -0.248649, -0.0663929, -0.0926947, -0.0542995, -0.162701, 0.121945, 0.10048, 0.0186316, 0.146404, 0.0111032, -0.0296954, -0.122936, 0.234017, -0.0891161, 0.0869579, -0.0127418, 0.0190202, -0.177499, -0.0487418, 0.142577, -0.170553, 0.153519, -0.135456, 0.0283185, 0.142917, -0.0455703, 0.026878, -0.0576573, -0.137349, 0.0987664, -268553e-8, 0.01245, 0.120053] }], outWeight: [-0.115377, 0.219206, 0.228079, 0.169751, -0.323197, 0.199026, 0.165426, 0.06211, -0.342595, 0.232085, 0.295118, -0.124853, -0.382553, -0.0773456, 0.42656, 0.0551735, -0.0702488, 0.40476, 0.333905, 0.267593, -0.252118, 0.480875, 0.308751, -0.337633, 0.543951, 0.45543, 0.297107, -0.206947, 0.199849, 0.331599, -276023e-8, 0.28316, -0.279137, 0.288249, 0.346102, 0.41851, -0.073775, 0.358454, 0.303407, -0.278565, -0.287981, 0.212905, 0.306162, -0.38354, -0.24224, -0.280878, 0.0596796, 0.398573, 0.0396955, 0.179742, 0.28525, 0.358802, -0.236898, 0.428711, 0.453057, -0.181867, 0.375475, 0.116166, 0.339097, -0.473563, 0.345752, 0.290996, -0.224887, 0.207567], outBias: [0.0253716, -0.192495] };

// src/shared/mlp.ts
var sigmoid = (score) => 1 / (1 + Math.exp(-score));
var dense = ({ weights, bias }, input) => weights.map((row, j) => row.reduce((sum, w, i) => sum + w * (input[i] ?? 0), bias[j] ?? 0));
var forward = ({ hidden, output }, scaled) => dense(output, dense(hidden, scaled).map(Math.tanh));
var standardize = ({ mean: mean2, scale }, values) => values.map((v, i) => (v - (mean2[i] ?? 0)) / (scale[i] ?? 1));
var checkMlpShape = (model, what) => {
  const { features, mean: mean2, scale, hidden, output } = model;
  checkLength(what, "mean", mean2, features.length);
  checkLength(what, "scale", scale, features.length);
  hidden.weights.forEach((row, j) => checkLength(what, `hidden row ${j}`, row, features.length));
  checkLength(what, "hidden bias", hidden.bias, hidden.weights.length);
  output.weights.forEach((row, k) => checkLength(what, `output row ${k}`, row, hidden.weights.length));
  checkLength(what, "output bias", output.bias, output.weights.length);
};
var inputIndexes = (model, names, what) => model.features.map((name) => {
  const at = names.indexOf(name);
  if (at < 0) throw new Error(`${what} reads an unknown feature: ${name}`);
  return at;
});
var checkInputLayout = (what, features, expected, sized) => {
  const same = features.length === expected.length && features.every((name, i) => name === expected[i]);
  if (!same) throw new Error(`${what} must read the bundled model's ${expected.length} features, in its order`);
  Object.entries(sized).forEach(([name, values]) => {
    if (values.length !== expected.length) throw new Error(`${what}: ${name} has ${values.length} entries, expected ${expected.length}`);
  });
};
var checkLength = (what, name, values, length) => {
  if (values.length !== length) throw new Error(`${what}: ${name} has ${values.length} entries, expected ${length}`);
};
var scoreProbability = (model, indexes, features) => sigmoid(forward(model, standardize(model, indexes.map((at) => features[at] ?? 0)))[0] ?? 0);
var fit = (values) => {
  const n = values.length;
  if (n < 2) return { slope: 0, r2: 0 };
  const meanX = (n - 1) / 2;
  const meanY = values.reduce((sum, v) => sum + v, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  values.forEach((v, i) => {
    sxy += (i - meanX) * (v - meanY);
    sxx += (i - meanX) ** 2;
    syy += (v - meanY) ** 2;
  });
  const slope = sxx > 0 ? sxy / sxx : 0;
  return { slope, r2: sxx > 0 && syy > 0 ? sxy * sxy / (sxx * syy) : 0 };
};

// src/grid/beat-net.ts
var BEAT_NET_MODEL = beat_net_model_default;
var BANDS2 = 5;
var FEATURES_PER_BAND = 3;
var MAX_GAP_MS = 250;
var GruCell = class {
  constructor(layer, inputs, hidden) {
    this.layer = layer;
    this.inputs = inputs;
    this.hidden = hidden;
    this.step = (x) => {
      const { weight_ih: wi, weight_hh: wh, bias_ih: bi, bias_hh: bh } = this.layer;
      const { inputs, hidden, h, gi, gh } = this;
      for (let row = 0; row < 3 * hidden; row++) {
        let sumI = bi[row];
        const offI = row * inputs;
        for (let c = 0; c < inputs; c++) sumI += wi[offI + c] * x[c];
        gi[row] = sumI;
        let sumH = bh[row];
        const offH = row * hidden;
        for (let c = 0; c < hidden; c++) sumH += wh[offH + c] * h[c];
        gh[row] = sumH;
      }
      for (let j = 0; j < hidden; j++) {
        const r = sigmoid(gi[j] + gh[j]);
        const z = sigmoid(gi[hidden + j] + gh[hidden + j]);
        const n = Math.tanh(gi[2 * hidden + j] + r * gh[2 * hidden + j]);
        h[j] = (1 - z) * n + z * h[j];
      }
      return h;
    };
    this.reset = () => {
      this.h.fill(0);
    };
    this.h = new Float64Array(hidden);
    this.gi = new Float64Array(3 * hidden);
    this.gh = new Float64Array(3 * hidden);
  }
};
var BeatNet = class {
  constructor(model, onHop) {
    this.model = model;
    this.slow = new Float64Array(BANDS2);
    this.fast = new Float64Array(BANDS2);
    this.prev = new Float64Array(BANDS2);
    this.hopDb = new Float64Array(BANDS2);
    this.lastDb = new Float64Array(BANDS2);
    this.nowDb = new Float64Array(BANDS2);
    this.lastT = null;
    this.nextHop = 0;
    this.started = false;
    /** Adds one frame: the five onset-band levels (% of full scale). Runs the network on every 10 ms hop the frame completes. */
    this.push = (t, levels) => {
      const { floorDb, hopMs } = this.model;
      const db = this.hopDb;
      if (this.lastT !== null && t - this.lastT > MAX_GAP_MS) this.reset();
      if (this.lastT === null) {
        for (let b = 0; b < BANDS2; b++) this.lastDb[b] = Math.max(floorDb, 20 * Math.log10(Math.max(levels[b] ?? 0, 1e-6)));
        this.lastT = t;
        this.nextHop = t;
        this.runHop(t, this.lastDb);
        this.nextHop = t + hopMs;
        return;
      }
      const fromT = this.lastT;
      if (t <= fromT) return;
      const now = this.nowDb;
      for (let b = 0; b < BANDS2; b++) now[b] = Math.max(floorDb, 20 * Math.log10(Math.max(levels[b] ?? 0, 1e-6)));
      while (this.nextHop <= t) {
        const f = (this.nextHop - fromT) / (t - fromT);
        for (let b = 0; b < BANDS2; b++) db[b] = this.lastDb[b] + (now[b] - this.lastDb[b]) * f;
        this.runHop(this.nextHop, db);
        this.nextHop += hopMs;
      }
      this.lastDb.set(now);
      this.lastT = t;
    };
    this.reset = () => {
      this.cells.forEach((cell) => cell.reset());
      this.lastT = null;
      this.started = false;
    };
    this.runHop = (t, db) => {
      const x = this.features;
      for (let b = 0; b < BANDS2; b++) {
        const d = db[b];
        if (!this.started) {
          this.slow[b] = d;
          this.fast[b] = d;
          this.prev[b] = d;
        }
        x[b * FEATURES_PER_BAND] = (d - this.slow[b]) / 20;
        x[b * FEATURES_PER_BAND + 1] = Math.max(0, d - this.fast[b]) / 10;
        x[b * FEATURES_PER_BAND + 2] = Math.max(0, d - this.prev[b]) / 10;
        this.slow[b] += (d - this.slow[b]) * this.slowAlpha;
        this.fast[b] += (d - this.fast[b]) * this.fastAlpha;
        this.prev[b] = d;
      }
      this.started = true;
      let input = x;
      for (const cell of this.cells) input = cell.step(input);
      const { outWeight, outBias, hidden } = this.model;
      const logit = (row) => {
        let sum = outBias[row];
        for (let c = 0; c < hidden; c++) sum += outWeight[row * hidden + c] * input[c];
        return sum;
      };
      this.onHop({ t, beat: sigmoid(logit(0)), downbeat: sigmoid(logit(1)) });
    };
    if (model.inputs !== BANDS2 * FEATURES_PER_BAND || model.layers.length === 0) throw new Error("beat net: unexpected model shape");
    this.cells = model.layers.map((layer, i) => new GruCell(layer, i === 0 ? model.inputs : model.hidden, model.hidden));
    this.features = new Float64Array(model.inputs);
    this.slowAlpha = 1 - Math.exp(-model.hopMs / model.slowTauMs);
    this.fastAlpha = 1 - Math.exp(-model.hopMs / model.fastTauMs);
    this.onHop = onHop;
  }
};

// src/grid/beat-grid-model.json
var beat_grid_model_default = {
  trainedOn: "Raveform folds 0,1,2,3,4,5, 1027 tracks",
  downbeat: [
    [0.6342, 0.4933, -0.3709, -0.6162, 0.014, 1.0894, 0.275, 0.5342, 0.2676, 0.9049, 0.8019, 0.1249, -0.1729, -0.2886, 0.5252],
    [-0.124, -0.158, 0.3384, 0.7093, -0.0822, -0.7935, -0.2416, -0.2739, -0.0454, -0.5471, 0.5714, 0.2108, 0.2707, 0.07, 0.2776],
    [-0.4373, 52e-4, -0.1772, -0.6977, 0.2576, 0.1146, -0.0665, -0.0159, -0.0603, -0.071, -1.2506, -0.2105, -0.1271, -0.0217, -0.7618],
    [-0.0729, -0.3405, 0.2097, 0.6046, -0.1895, -0.4105, 0.033, -0.2443, -0.1619, -0.2869, -0.1226, -0.1252, 0.0293, 0.2403, -0.0411]
  ],
  phrase: [
    [0.2102, -0.0473, 0.0115, -0.2597, 0.1233, 0.3406, 0.0498, 0.1412, -0.0743, 0.3354, 0.3201, 5e-4, 0.0103, -0.0401, 0.1439, -0.242, 0.224, -0.0335, 0.0304, -0.0618],
    [-0.2611, 0.1111, -0.2304, -0.0476, 0.0437, -0.304, 0.0635, -0.0915, 0.0795, -0.1974, 0.1934, -0.0393, -0.034, 0.102, 0.2228, 0.082, -0.0629, 0.1133, -0.062, -0.0906],
    [0.1664, 0.1207, -87e-4, -0.0789, -0.174, 0.1312, -0.1132, 0.0568, -0.0932, -0.04, -0.381, 0.1794, -96e-4, 0.1609, -0.1936, 0.0309, -0.1116, -3e-4, -0.0139, 0.0364],
    [-0.115, -0.1426, 0.0498, 0.0474, -0.04, 13e-4, -0.0556, 95e-4, 0.021, 0.0412, 0.1044, -0.016, -0.0222, -0.2106, -0.11, -0.0239, -0.1335, -0.1125, -0.075, 0.2167],
    [0.0286, 0.1082, 0.1968, 0.0584, 0.0218, 0.2065, 0.1322, 0.0777, 0.0427, 0.2667, -0.1307, 64e-4, -0.0409, -0.0689, -0.1538, 0.3659, 0.2288, 0.0883, 0.208, -0.0861],
    [0.0626, -0.0619, 0.059, 0.0804, -0.0365, -0.1252, 0.0204, -0.07, -14e-4, -0.1442, -0.0391, -0.1261, -0.0234, -0.0428, -0.089, -0.3584, -0.1374, -0.0278, 0.0761, 0.0374],
    [-0.0175, 92e-4, -0.0343, 0.1595, 0.0124, -0.1298, -0.1003, -96e-4, -0.0259, -0.1381, 38e-4, 0.0671, 0.0457, 0.0616, -37e-4, 0.1701, -0.0295, -0.0821, -0.0353, 29e-4],
    [-0.0744, -0.0973, -0.0438, 0.0405, 0.0491, -0.1207, 32e-4, -0.1141, 0.0516, -0.1238, -0.071, -0.072, 0.074, 0.0379, 0.1834, -0.0246, 0.0221, 0.0546, -0.1283, -0.055]
  ]
};

// src/grid/beat-grid.ts
var DEFAULT_GRID_OPTIONS = {
  phaseWindowMs: 8e3,
  phaseEveryMs: 250,
  phaseFollow: 0.4,
  phaseJump: 0.2,
  phaseJumpUpdates: 24,
  offbeatJump: 0.4,
  offbeatJumpScale: 3,
  downbeatMemoryBars: 24,
  phraseMemoryBars: 24,
  switchBars: 2,
  phraseSwitchBars: 2,
  latencyMs: 25,
  netDownbeatWeight: 0
};
var BEAT_NET_LATENCY_MS = 4;
var BEAT_NET_DOWNBEAT_WEIGHT = 3;
var BANDS3 = 5;
var BIN_MS = 5;
var SMOOTH_BINS = 4;
var GUARD_BINS = 12;
var RECENT_MS = 2e3;
var BEATS_PER_BAR = 4;
var BARS_PER_PHRASE = 8;
var FLOOR_DB2 = -60;
var DOWNBEAT_WEIGHTS = beat_grid_model_default.downbeat;
var PHRASE_WEIGHTS = beat_grid_model_default.phrase;
var BEAT_CUES = BANDS3 * 3;
var BAR_CUES = BANDS3 * 4;
var toDb3 = (level) => Math.max(FLOOR_DB2, 20 * Math.log10(Math.max(level, 1e-6)));
var wrap = (value, period) => (value % period + period) % period;
var Accumulator = class {
  constructor(size, cues, weights) {
    this.size = size;
    this.cues = cues;
    this.weights = weights;
    this.leader = 0;
    this.challenger = -1;
    this.challengerRuns = 0;
    this.add = (position, cues, decay) => {
      const values = this.values[wrap(position, this.size)];
      for (let c = 0; c < this.cues; c++) values[c] = values[c] * decay + cues[c];
    };
    // Each hypothesis d ("position d is the line") from every position's cues, each cue taken relative to its mean over the positions.
    this.score = () => {
      this.scores.fill(0);
      for (let c = 0; c < this.cues; c++) {
        let mean2 = 0;
        for (let p = 0; p < this.size; p++) mean2 += this.values[p][c] / this.size;
        if (mean2 <= 1e-6) continue;
        for (let d = 0; d < this.size; d++) {
          for (let r = 0; r < this.size; r++) this.scores[d] += this.weights[r][c] * (this.values[(d + r) % this.size][c] / mean2);
        }
      }
    };
    /** The position that leads, kept until another has led for `runs` calls in a row. `bonus` is added to each hypothesis's score. */
    this.lead = (runs, bonus = null) => {
      this.score();
      if (bonus) for (let p = 0; p < this.size; p++) this.scores[p] += bonus[p] ?? 0;
      let best = 0;
      for (let p = 1; p < this.size; p++) if (this.scores[p] > this.scores[best]) best = p;
      if (best === this.leader) {
        this.challengerRuns = 0;
        return this.leader;
      }
      this.challengerRuns = best === this.challenger ? this.challengerRuns + 1 : 1;
      this.challenger = best;
      if (this.challengerRuns >= runs) {
        this.leader = best;
        this.challengerRuns = 0;
      }
      return this.leader;
    };
    /** How far the leader's share of the evidence (a softmax over the hypotheses) is above chance, 0 to 1. */
    this.confidence = () => {
      let top = -Infinity;
      for (let p = 0; p < this.size; p++) top = Math.max(top, this.scores[p]);
      let sum = 0;
      for (let p = 0; p < this.size; p++) sum += Math.exp(this.scores[p] - top);
      const share = Math.exp(this.scores[this.leader] - top) / sum;
      return Math.max(0, Math.min(1, (share - 1 / this.size) / (1 - 1 / this.size)));
    };
    this.values = Array.from({ length: size }, () => new Float64Array(cues));
    this.scores = new Float64Array(size);
  }
};
var BeatGrid = class {
  constructor(tempo, options = {}, beatNet = null) {
    this.tempo = tempo;
    this.anchor = null;
    this.nextBeat = Infinity;
    this.beatCount = 0;
    this.jumpRuns = 0;
    this.nextPhase = 0;
    // Per frame since the last beat: band levels in dB (for the change across beats and bars) and the clap and kick rises.
    this.bandSums = new Float64Array(BANDS3);
    this.frames = 0;
    this.lastDb = new Float64Array(BANDS3);
    // The last couple of seconds of frames (time, then each band's rise), so each beat's own hits can be read from a window around it.
    this.recent = [];
    this.lastBeatMs = null;
    this.followers = new Float64Array(BANDS3).fill(FLOOR_DB2);
    // The last four beats' level profiles and the last two beats' rises, oldest first, for the cues of the beat two back.
    this.beatProfiles = [];
    this.beatRises = [];
    this.beatCues = new Float64Array(BEAT_CUES);
    this.downbeat = new Accumulator(BEATS_PER_BAR, BEAT_CUES, DOWNBEAT_WEIGHTS);
    this.phrase = new Accumulator(BARS_PER_PHRASE, BAR_CUES, PHRASE_WEIGHTS);
    this.downbeatPosition = 0;
    this.phrasePosition = 0;
    this.barCount = 0;
    this.lastBeatInBar = 0;
    // The place in the bar (0 to 3, on the beat count) of the beat at lastBeatMs, for the evidence read around it a beat later.
    this.lastBeatPosition = 0;
    this.barStartRise = new Float64Array(BANDS3);
    // The last eight bars' level profiles and the rises on their first beats, oldest first, for the cues of the bar line four back.
    this.barProfiles = [];
    this.barRises = [];
    this.barCues = new Float64Array(BAR_CUES);
    this.barSum = new Float64Array(BANDS3);
    this.barBeats = 0;
    this.state = null;
    // The beat network's hops of the last phase window (time, beat probability), when the grid runs one.
    this.netTimes = [];
    this.netBeat = [];
    this.netDown = [];
    // The network's downbeat strength around each beat, per position in the bar, decaying like the fitted cues; and its bonus per hypothesis.
    this.netDownbeat = new Float64Array(BEATS_PER_BAR);
    this.netBonus = new Float64Array(BEATS_PER_BAR);
    this.lastActivation = null;
    this.addActivation = (activation) => {
      this.lastActivation = activation;
      this.netTimes.push(activation.t);
      this.netBeat.push(activation.beat);
      this.netDown.push(activation.downbeat);
      if (this.netTimes[0] < activation.t - this.options.phaseWindowMs - 2e3) {
        const keep = this.netTimes.findIndex((time) => time >= activation.t - this.options.phaseWindowMs - 1e3);
        this.netTimes.splice(0, keep);
        this.netBeat.splice(0, keep);
        this.netDown.splice(0, keep);
      }
    };
    /** The beat network's last hop (null without one): how likely a beat and a downbeat are right now. */
    this.getActivation = () => this.lastActivation;
    /** Adds one frame (call after the tempo tracker's push for the same frame). Returns true on the frame a beat lands. */
    this.push = (t, levels) => {
      this.net?.push(t, levels);
      for (let b = 0; b < BANDS3; b++) {
        const db = toDb3(levels[b] ?? 0);
        this.bandSums[b] += db;
        this.lastDb[b] = db;
      }
      this.frames++;
      const frame = new Float64Array(BANDS3 + 1);
      frame[0] = t;
      for (let b = 0; b < BANDS3; b++) frame[b + 1] = this.rise(b, levels);
      this.recent.push(frame);
      if (this.recent[0][0] < t - RECENT_MS) this.recent.splice(0, this.recent.findIndex((f) => f[0] >= t - RECENT_MS / 2));
      const period = this.tempo.getPeriodMs();
      if (period === null) {
        this.anchor = null;
        this.state = null;
        return false;
      }
      if (t >= this.nextPhase) {
        this.nextPhase = t + this.options.phaseEveryMs;
        this.updatePhase(t, period);
      }
      if (this.anchor === null || t < this.nextBeat) return false;
      this.onBeat(this.nextBeat, period);
      this.nextBeat = this.scheduleNext(period, t);
      return true;
    };
    // The next beat on the clock after the last one that fired (at least half a beat after it, so a correction never fires one twice), or
    // after now when none has. Scheduled from the last fired beat, not from now, so a correction on the frame a beat is due cannot skip it.
    this.scheduleNext = (period, t) => {
      const anchor = this.anchor;
      const after = this.lastBeatMs === null ? t : this.lastBeatMs + period / 2;
      return anchor + Math.ceil((after - anchor) / period + 1e-9) * period;
    };
    this.getState = () => this.state;
    // How far a band rose on this frame over its own last 30 ms (the same kind of rise the tempo tracker reads).
    this.rise = (band, levels) => {
      const db = toDb3(levels[band] ?? 0);
      const follower = this.followers[band];
      const rise = Math.max(0, db - follower);
      this.followers[band] = follower + (db - follower) * 0.4;
      return rise;
    };
    // Scores every phase of the period against the recent onsets and moves the clock toward the best one.
    this.updatePhase = (t, period) => {
      const { times, strength } = this.net ? { times: this.netTimes, strength: this.netBeat } : this.tempo.getOnsets();
      const n = this.bins.length;
      const start = t - n * BIN_MS;
      this.bins.fill(0);
      for (let k = 1; k < times.length; k++) {
        const bin = Math.floor((times[k] - start) / BIN_MS);
        if (bin >= 0 && bin < n) this.bins[bin] += strength[k];
      }
      let running = 0;
      const smoothed = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        running += this.bins[i] - (i >= SMOOTH_BINS ? this.bins[i - SMOOTH_BINS] : 0);
        smoothed[i] = running;
      }
      const periodBins = period / BIN_MS;
      const newest = n - 1 - GUARD_BINS;
      let bestAt = newest;
      let bestScore = -1;
      for (let first = newest; first > newest - periodBins; first--) {
        let score = 0;
        for (let at = first; at >= 0; at -= periodBins) score += smoothed[Math.round(at)] ?? 0;
        if (score > bestScore) {
          bestScore = score;
          bestAt = first;
        }
      }
      const measured = start + (bestAt + 0.5) * BIN_MS - (SMOOTH_BINS - 1) / 2 * BIN_MS - this.options.latencyMs;
      if (this.anchor === null) {
        this.anchor = measured;
        this.nextBeat = this.scheduleNext(period, t);
        return;
      }
      const error = wrap(measured - this.anchor + period / 2, period) - period / 2;
      if (Math.abs(error) <= period * this.options.phaseJump) {
        this.anchor += error * this.options.phaseFollow;
        this.jumpRuns = 0;
      } else if (++this.jumpRuns >= this.options.phaseJumpUpdates * (Math.abs(error) > period * this.options.offbeatJump ? this.options.offbeatJumpScale : 1)) {
        this.anchor += error;
        this.jumpRuns = 0;
      }
      this.nextBeat = this.scheduleNext(period, t);
    };
    // A beat lands: the cues for the beat two back (now that the two beats after it are known), then the downbeat and phrase decisions.
    this.onBeat = (beatMs, period) => {
      const { downbeatMemoryBars, phraseMemoryBars, switchBars, phraseSwitchBars } = this.options;
      const profile = Float64Array.from(this.bandSums, (sum) => sum / Math.max(this.frames, 1));
      this.bandSums.fill(0);
      this.frames = 0;
      if (this.lastBeatMs !== null) this.beatCount += Math.max(0, Math.round((beatMs - this.lastBeatMs) / period) - 1);
      const position = this.beatCount % BEATS_PER_BAR;
      if (this.lastBeatMs !== null) {
        const rise = new Float64Array(BANDS3);
        for (const frame of this.recent) {
          const time = frame[0];
          if (time < this.lastBeatMs - period / 4 || time > this.lastBeatMs + period / 2) continue;
          for (let b = 0; b < BANDS3; b++) rise[b] = Math.max(rise[b], frame[b + 1]);
        }
        this.beatRises.push(rise);
        if (this.beatRises.length > 2) this.beatRises.shift();
        if (this.lastBeatInBar === 1) this.barStartRise = rise;
        if (this.net) this.addNetDownbeat(this.lastBeatMs, period, this.lastBeatPosition);
      }
      this.lastBeatMs = beatMs;
      this.beatProfiles.push(profile);
      if (this.beatProfiles.length > 4) this.beatProfiles.shift();
      if (this.beatProfiles.length === 4 && this.beatRises.length === 2) {
        const [i0, i1, i2, i3] = this.beatProfiles;
        const rise = this.beatRises[0];
        for (let b = 0; b < BANDS3; b++) {
          this.beatCues[b] = rise[b];
          this.beatCues[BANDS3 + b] = Math.abs(i2[b] - i1[b]);
          this.beatCues[2 * BANDS3 + b] = Math.abs((i2[b] + i3[b]) / 2 - (i0[b] + i1[b]) / 2);
        }
        this.downbeat.add(position - 2, this.beatCues, Math.exp(-1 / downbeatMemoryBars));
      }
      this.lastBeatPosition = position;
      this.beatCount++;
      if (position === BEATS_PER_BAR - 1) this.downbeatPosition = this.downbeat.lead(switchBars, this.net ? this.netBonusScores() : null);
      const beatInBar = wrap(this.beatCount - 1 - this.downbeatPosition, BEATS_PER_BAR) + 1;
      this.lastBeatInBar = beatInBar;
      for (let b = 0; b < BANDS3; b++) this.barSum[b] += profile[b];
      this.barBeats++;
      if (beatInBar === 1) {
        const bar = Float64Array.from(this.barSum, (sum) => sum / Math.max(this.barBeats, 1));
        this.barSum.fill(0);
        this.barBeats = 0;
        this.onBar(bar, Math.exp(-1 / phraseMemoryBars), phraseSwitchBars);
      }
      const barInPhrase = wrap(this.barCount - 1 - this.phrasePosition, BARS_PER_PHRASE) + 1;
      this.state = {
        beat: this.beatCount,
        beatInBar,
        barInPhrase,
        periodMs: period,
        lastBeatMs: beatMs,
        nextBeatMs: beatMs + period,
        downbeatConfidence: this.downbeat.confidence(),
        phraseConfidence: this.phrase.confidence()
      };
    };
    // The network's strongest downbeat output around a beat (a quarter beat before to half a beat after, now all heard), kept for its place.
    this.addNetDownbeat = (beatMs, period, position) => {
      let top = 0;
      for (let k = this.netTimes.length - 1; k >= 0; k--) {
        const time = this.netTimes[k];
        if (time < beatMs - period / 4) break;
        if (time <= beatMs + period / 2) top = Math.max(top, this.netDown[k]);
      }
      const at = wrap(position, BEATS_PER_BAR);
      this.netDownbeat[at] = this.netDownbeat[at] * Math.exp(-1 / this.options.downbeatMemoryBars) + top;
    };
    // Hypothesis d ("position d is beat 1"): the weighted share of the network's downbeat evidence at d, against the mean over positions.
    this.netBonusScores = () => {
      let mean2 = 0;
      for (let p = 0; p < BEATS_PER_BAR; p++) mean2 += this.netDownbeat[p] / BEATS_PER_BAR;
      for (let p = 0; p < BEATS_PER_BAR; p++) {
        this.netBonus[p] = mean2 > 1e-6 ? this.options.netDownbeatWeight * (this.netDownbeat[p] / mean2 - 1) : 0;
      }
      return this.netBonus;
    };
    // A bar line: the bar that just finished, and with eight of them the cues of the bar line four back (four bars on each side of it).
    this.onBar = (bar, decay, switchBars) => {
      this.barProfiles.push(bar);
      this.barRises.push(this.barStartRise);
      if (this.barProfiles.length > 8) {
        this.barProfiles.shift();
        this.barRises.shift();
      }
      if (this.barProfiles.length === 8) {
        const bars = this.barProfiles;
        const rise = this.barRises[4];
        const mean2 = (from, to, b) => {
          let sum = 0;
          for (let i = from; i < to; i++) sum += bars[i][b];
          return sum / (to - from);
        };
        for (let b = 0; b < BANDS3; b++) {
          this.barCues[b] = rise[b];
          this.barCues[BANDS3 + b] = Math.abs(bars[4][b] - bars[3][b]);
          this.barCues[2 * BANDS3 + b] = Math.abs(mean2(4, 6, b) - mean2(2, 4, b));
          this.barCues[3 * BANDS3 + b] = Math.abs(mean2(4, 8, b) - mean2(0, 4, b));
        }
        this.phrase.add(this.barCount - 4, this.barCues, decay);
      }
      this.barCount++;
      this.phrasePosition = this.phrase.lead(switchBars);
    };
    const netDefaults = beatNet ? { latencyMs: BEAT_NET_LATENCY_MS, netDownbeatWeight: BEAT_NET_DOWNBEAT_WEIGHT } : {};
    this.options = { ...DEFAULT_GRID_OPTIONS, ...netDefaults, ...options };
    this.bins = new Float64Array(Math.ceil(this.options.phaseWindowMs / BIN_MS));
    this.net = beatNet ? new BeatNet(beatNet, this.addActivation) : null;
  }
};

// src/sections/section-features.ts
var TICK_MS = 50;
var SLOT_MS = 250;
var TICKS_PER_SLOT = SLOT_MS / TICK_MS;
var BANDS4 = 5;
var SLOT_CAPACITY = 480;
var TICK_CAPACITY = 64;
var PEAK_REF_SLOTS = 360;
var PEAK_BOX_SLOTS = 8;
var PEAK_PERCENTILE = 0.9;
var FLOOR_POWER = 1e-6;
var BASS_FULL_DB = -3;
var BASS_GONE_DB = -10;
var SINCE_CAP_S = 60;
var AGE_CAP_S = 240;
var RECENT_SINCE_SLOTS = 12;
var SILENCE_DB = -30;
var QUIET_DB = -15;
var SILENCE_FLOOR_DB = -30;
var RUN_CAP_S = 10;
var SHAPE_TAU_SLOTS = 120;
var BEATS_PER_PHRASE = 32;
var GRID_FEATURE_NAMES = [
  "gridLocked",
  "beatInBar",
  "barInPhrase",
  "beatsIntoPhrase",
  "beatsToLine",
  "beatPhase",
  "downbeatConfidence",
  "phraseConfidence",
  "nearLine1",
  "nearLine2",
  "nearLine4"
];
var gridColumns = (grid, t, out, at) => {
  if (!grid) {
    out.fill(0, at, at + GRID_FEATURE_NAMES.length);
    return;
  }
  const phase = Math.min(0.999, Math.max(0, (t - grid.lastBeatMs) / grid.periodMs));
  const into = (grid.barInPhrase - 1) * 4 + (grid.beatInBar - 1) + phase;
  const fromLine = Math.min(into, BEATS_PER_PHRASE - into);
  const values = [
    1,
    grid.beatInBar,
    grid.barInPhrase,
    into,
    BEATS_PER_PHRASE - into,
    phase,
    grid.downbeatConfidence,
    grid.phraseConfidence,
    fromLine <= 1 ? 1 : 0,
    fromLine <= 2 ? 1 : 0,
    fromLine <= 4 ? 1 : 0
  ];
  values.forEach((value, k) => {
    out[at + k] = value;
  });
};
var FEATURE_NAMES = [
  ...["rel2", "rel8", "step", "slope8", "slope16", "pump", "flux", "fluxSlope", "min15", "rel05", "jump", "recover"].flatMap((name) => ["bass", "lo", "mid", "hi", "air"].map((band) => `${name}_${band}`)),
  "relTotal",
  "stepTotal",
  "beats2",
  "beats8",
  "beatTrend",
  "age",
  "sinceBassFull",
  "sinceBassGone",
  "tilt",
  "tiltSlope",
  "pumpReturn_bass",
  "pumpReturn_lo",
  "beatReturn",
  "gap4",
  "bassOutJustEnded",
  "bassInJustEnded",
  "silenceNow",
  "silenceLast",
  "sinceSilence",
  "quietNow",
  "quietLast",
  "sinceQuiet",
  "levelBeforeQuiet",
  "shapeShift",
  "shapeShiftNow",
  ...GRID_FEATURE_NAMES
];
var FEATURE_COUNT = FEATURE_NAMES.length;
var SINCE_BASS_FULL = FEATURE_NAMES.indexOf("sinceBassFull");
var SINCE_BASS_GONE = FEATURE_NAMES.indexOf("sinceBassGone");
var toDb4 = (power) => 10 * Math.log10(Math.max(power, FLOOR_POWER));
var slopeOf = (values) => {
  const n = values.length;
  const meanX = (n - 1) / 2;
  let meanY = 0;
  for (const v of values) meanY += v / n;
  let sxy = 0;
  let sxx = 0;
  values.forEach((y, x) => {
    sxy += (x - meanX) * (y - meanY);
    sxx += (x - meanX) ** 2;
  });
  return sxx === 0 ? 0 : sxy / sxx;
};
var Ring = class {
  constructor(capacity) {
    this.capacity = capacity;
    this.head = 0;
    this.size = 0;
    this.push = (value) => {
      this.data[this.head] = value;
      this.head = (this.head + 1) % this.capacity;
      this.size = Math.min(this.size + 1, this.capacity);
    };
    /** The value `back` steps before the newest (0 is the newest). */
    this.at = (back) => this.data[(this.head - 1 - back + this.capacity * 2) % this.capacity] ?? 0;
    this.clear = () => {
      this.head = 0;
      this.size = 0;
    };
    this.data = new Float64Array(capacity);
  }
};
var RunTracker = class {
  constructor() {
    this.now = 0;
    this.last = 0;
    this.since = RUN_CAP_S;
    this.step = (holds) => {
      if (holds) {
        this.now = Math.min(RUN_CAP_S, this.now + SLOT_MS / 1e3);
        return;
      }
      if (this.now > 0) {
        this.last = this.now;
        this.since = 0;
        this.now = 0;
        return;
      }
      this.since = Math.min(RUN_CAP_S, this.since + SLOT_MS / 1e3);
      if (this.since >= RUN_CAP_S) this.last = 0;
    };
    this.clear = () => {
      this.now = 0;
      this.last = 0;
      this.since = RUN_CAP_S;
    };
  }
};
var SectionFeatures = class {
  constructor() {
    // Per tick: mean power per band. Per slot: mean power per band, tick-to-tick pumping and jumps per band, beats.
    this.tickPower = Array.from({ length: BANDS4 }, () => new Ring(TICK_CAPACITY));
    this.slotPower = Array.from({ length: BANDS4 }, () => new Ring(SLOT_CAPACITY));
    this.slotPump = Array.from({ length: BANDS4 }, () => new Ring(SLOT_CAPACITY));
    this.slotFlux = Array.from({ length: BANDS4 }, () => new Ring(SLOT_CAPACITY));
    this.slotBeats = new Ring(SLOT_CAPACITY);
    this.sums = new Float64Array(BANDS4);
    this.lastTickDb = new Float64Array(BANDS4);
    this.pumpSums = new Float64Array(BANDS4);
    this.pumpSquares = new Float64Array(BANDS4);
    this.fluxSums = new Float64Array(BANDS4);
    this.frames = 0;
    this.beatsInTick = 0;
    this.tickInput = new Float64Array(BANDS4);
    this.lastTick = new Float64Array(BANDS4);
    this.lastTickBeats = 0;
    this.ticksInSlot = 0;
    /** How many ticks have been added since the start (or the last reset). */
    this.ticks = 0;
    this.beatsInSlot = 0;
    this.tickStart = null;
    this.slots = 0;
    this.lastBassFull = 0;
    this.lastBassGone = 0;
    // The last few values of how long the bass had been out (or in): the moment it comes back, that length is what tells a drop from a fill.
    this.recentBassOut = new Ring(RECENT_SINCE_SLOTS);
    this.recentBassIn = new Ring(RECENT_SINCE_SLOTS);
    this.silence = new RunTracker();
    this.quiet = new RunTracker();
    this.levelBeforeQuiet = 0;
    this.usualShape = new Float64Array(BANDS4);
    this.shapeBefore = new Float64Array(BANDS4);
    this.shapeSlots = 0;
    this.lastSlot = { total: 0, bass: 0 };
    this.features = new Float64Array(FEATURE_COUNT);
    this.scratch = [];
    this.grid = null;
    this.gridT = 0;
    /**
     * Adds one frame, with the beat grid's state on it when there is one. Returns the feature vector when a 250 ms slot closes (the same array
     * every time: read it before the next push), otherwise null.
     */
    this.push = (t, levels, beat, grid = null) => {
      this.grid = grid;
      this.gridT = t;
      this.tickStart ?? (this.tickStart = t);
      for (let b = 0; b < BANDS4; b++) this.sums[b] += (levels[b] ?? 0) ** 2;
      this.frames++;
      if (beat) this.beatsInTick++;
      if (t - this.tickStart < TICK_MS) return null;
      this.tickStart = t - this.tickStart >= 2 * TICK_MS ? t : this.tickStart + TICK_MS;
      const frames = Math.max(this.frames, 1);
      for (let b = 0; b < BANDS4; b++) this.tickInput[b] = this.sums[b] / frames;
      const beats = this.beatsInTick;
      this.sums.fill(0);
      this.frames = 0;
      this.beatsInTick = 0;
      return this.tick(this.tickInput, beats);
    };
    /** Adds one 50 ms tick directly (mean power per band, beats in it): what `push` does once a tick of frames is in, and how a recorded session is replayed. */
    this.tick = (power, beats) => {
      this.ticks++;
      for (let b = 0; b < BANDS4; b++) this.lastTick[b] = power[b] ?? 0;
      this.lastTickBeats = beats;
      this.closeTick(power);
      this.beatsInSlot += beats;
      if (this.ticksInSlot < TICKS_PER_SLOT) return null;
      this.closeSlot();
      return this.compute();
    };
    /** The slot that just closed, in dB against the song's top level: the whole mix and the bass. Not part of the features (the tracker's turnaround rule reads it). */
    this.getLastSlot = () => this.lastSlot;
    /** The tick that was just added, for recording a session. */
    this.getLastTick = () => ({ power: this.lastTick, beats: this.lastTickBeats });
    /** Forgets everything (a new song after silence: the old song's levels say nothing about the new one). */
    this.reset = () => {
      for (const rings of [this.tickPower, this.slotPower, this.slotPump, this.slotFlux]) rings.forEach((ring) => ring.clear());
      this.slotBeats.clear();
      this.sums.fill(0);
      this.pumpSums.fill(0);
      this.pumpSquares.fill(0);
      this.fluxSums.fill(0);
      this.frames = 0;
      this.beatsInTick = 0;
      this.ticksInSlot = 0;
      this.ticks = 0;
      this.beatsInSlot = 0;
      this.tickStart = null;
      this.slots = 0;
      this.lastBassFull = 0;
      this.lastBassGone = 0;
      this.recentBassOut.clear();
      this.recentBassIn.clear();
      this.silence.clear();
      this.quiet.clear();
      this.levelBeforeQuiet = 0;
      this.usualShape.fill(0);
      this.shapeBefore.fill(0);
      this.shapeSlots = 0;
    };
    this.closeTick = (input) => {
      for (let b = 0; b < BANDS4; b++) {
        const power = input[b] ?? 0;
        const db = toDb4(power);
        this.tickPower[b].push(power);
        this.pumpSums[b] += db;
        this.pumpSquares[b] += db * db;
        if (this.tickPower[b].size > 1) this.fluxSums[b] += Math.max(0, db - this.lastTickDb[b]);
        this.lastTickDb[b] = db;
      }
      this.ticksInSlot++;
    };
    this.closeSlot = () => {
      const n = this.ticksInSlot;
      for (let b = 0; b < BANDS4; b++) {
        let power = 0;
        for (let k = 0; k < n; k++) power += this.tickPower[b].at(k) / n;
        this.slotPower[b].push(power);
        const mean2 = this.pumpSums[b] / n;
        this.slotPump[b].push(Math.sqrt(Math.max(0, this.pumpSquares[b] / n - mean2 * mean2)));
        this.slotFlux[b].push(this.fluxSums[b] / n);
      }
      this.slotBeats.push(this.beatsInSlot);
      this.pumpSums.fill(0);
      this.pumpSquares.fill(0);
      this.fluxSums.fill(0);
      this.ticksInSlot = 0;
      this.beatsInSlot = 0;
      this.slots++;
    };
    // Mean of a ring over the slots `from` to `to` back (inclusive start, exclusive end), clipped to what there is.
    this.meanOf = (ring, from, to) => {
      const end = Math.min(to, ring.size);
      if (end <= from) return ring.size > 0 ? ring.at(Math.min(from, ring.size - 1)) : 0;
      let sum = 0;
      for (let k = from; k < end; k++) sum += ring.at(k);
      return sum / (end - from);
    };
    // The five bands over the last 2 s, each against their mean: what the mix sounds like, whatever its loudness.
    this.shapeNow = () => {
      const db = Array.from({ length: BANDS4 }, (_, b) => this.levelDb(b, 0, 8));
      const mean2 = db.reduce((sum, v) => sum + v, 0) / BANDS4;
      return db.map((v) => v - mean2);
    };
    this.maxOf = (ring) => {
      let highest2 = 0;
      for (let k = 0; k < ring.size; k++) highest2 = Math.max(highest2, ring.at(k));
      return highest2;
    };
    this.levelDb = (band, from, to) => toDb4(this.meanOf(this.slotPower[band], from, to));
    // The band's top level: the 90th percentile of its 2 s means over the last 90 s.
    this.peakDb = (band) => {
      const ring = this.slotPower[band];
      const n = Math.min(ring.size, PEAK_REF_SLOTS);
      const box = Math.min(PEAK_BOX_SLOTS, n);
      const values = this.scratch;
      values.length = 0;
      let sum = 0;
      for (let k = 0; k < n; k++) {
        sum += ring.at(k);
        if (k >= box) sum -= ring.at(k - box);
        if (k >= box - 1) values.push(sum / box);
      }
      if (values.length === 0) return toDb4(0);
      values.sort((x, y) => x - y);
      return toDb4(values[Math.min(values.length - 1, Math.floor(values.length * PEAK_PERCENTILE))]);
    };
    this.compute = () => {
      const f = this.features;
      const peaks = [];
      let i = 0;
      for (let b = 0; b < BANDS4; b++) peaks.push(this.peakDb(b));
      const perBand = (value) => {
        for (let b = 0; b < BANDS4; b++) f[i++] = value(b);
      };
      const seconds = (b, count, width) => Array.from({ length: count }, (_, s) => this.levelDb(b, (count - 1 - s) * width * 4, (count - s) * width * 4));
      perBand((b) => this.levelDb(b, 0, 8) - peaks[b]);
      perBand((b) => this.levelDb(b, 0, 32) - peaks[b]);
      perBand((b) => this.levelDb(b, 0, 4) - this.levelDb(b, 6, 20));
      perBand((b) => slopeOf(seconds(b, 8, 1)));
      perBand((b) => slopeOf(seconds(b, 8, 2)) / 2);
      perBand((b) => this.meanOf(this.slotPump[b], 0, 8));
      perBand((b) => this.meanOf(this.slotFlux[b], 0, 8));
      perBand((b) => slopeOf(Array.from({ length: 8 }, (_, s) => this.meanOf(this.slotFlux[b], (7 - s) * 4, (8 - s) * 4))));
      perBand((b) => {
        let lowest = Infinity;
        for (let s = 0; s < 15; s++) lowest = Math.min(lowest, this.levelDb(b, s * 4, s * 4 + 4));
        return lowest - peaks[b];
      });
      perBand((b) => this.levelDb(b, 0, 2) - peaks[b]);
      perBand((b) => this.levelDb(b, 0, 2) - this.levelDb(b, 2, 10));
      perBand((b) => {
        let lowest = Infinity;
        for (let s = 2; s < 16; s += 2) lowest = Math.min(lowest, this.levelDb(b, s, s + 2));
        return this.levelDb(b, 0, 2) - lowest;
      });
      const total = (from, to) => {
        let power = 0;
        for (let b = 0; b < BANDS4; b++) power += this.meanOf(this.slotPower[b], from, to);
        return toDb4(power);
      };
      let peakTotal = 0;
      for (let b = 0; b < BANDS4; b++) peakTotal += 10 ** (peaks[b] / 10);
      f[i++] = total(0, 8) - toDb4(peakTotal);
      f[i++] = total(0, 4) - total(6, 20);
      const beats2 = this.meanOf(this.slotBeats, 0, 8) * 4;
      const beats8 = this.meanOf(this.slotBeats, 0, 32) * 4;
      f[i++] = beats2;
      f[i++] = beats8;
      f[i++] = beats2 - this.meanOf(this.slotBeats, 32, 64) * 4;
      f[i++] = Math.min(AGE_CAP_S, this.slots / 4);
      const bassRel = f[0];
      if (bassRel >= BASS_FULL_DB) this.lastBassFull = this.slots;
      if (bassRel <= BASS_GONE_DB) this.lastBassGone = this.slots;
      f[i++] = Math.min(SINCE_CAP_S, (this.slots - this.lastBassFull) / 4);
      f[i++] = Math.min(SINCE_CAP_S, (this.slots - this.lastBassGone) / 4);
      const tilt = (from, to) => (this.levelDb(3, from, to) + this.levelDb(4, from, to)) / 2 - (this.levelDb(0, from, to) + this.levelDb(1, from, to)) / 2;
      const usualTilt = (peaks[3] + peaks[4]) / 2 - (peaks[0] + peaks[1]) / 2;
      f[i++] = tilt(0, 8) - usualTilt;
      f[i++] = slopeOf(Array.from({ length: 8 }, (_, s) => tilt((7 - s) * 4, (8 - s) * 4)));
      f[i++] = this.meanOf(this.slotPump[0], 0, 4) - this.meanOf(this.slotPump[0], 8, 24);
      f[i++] = this.meanOf(this.slotPump[1], 0, 4) - this.meanOf(this.slotPump[1], 8, 24);
      f[i++] = (this.meanOf(this.slotBeats, 0, 4) - this.meanOf(this.slotBeats, 8, 24)) * 4;
      let gap = Infinity;
      for (let s = 0; s < 16; s++) {
        let power = 0;
        for (let b = 0; b < BANDS4; b++) power += this.slotPower[b].size > s ? this.slotPower[b].at(s) : 0;
        gap = Math.min(gap, toDb4(power));
      }
      f[i++] = gap - toDb4(peakTotal);
      this.recentBassOut.push(f[SINCE_BASS_FULL]);
      this.recentBassIn.push(f[SINCE_BASS_GONE]);
      f[i++] = this.maxOf(this.recentBassOut);
      f[i++] = this.maxOf(this.recentBassIn);
      const slotDb = toDb4(this.slotPower.reduce((sum, ring) => sum + ring.at(0), 0));
      const rel = slotDb - toDb4(peakTotal);
      this.lastSlot.total = rel;
      this.lastSlot.bass = toDb4(this.slotPower[0].at(0)) - peaks[0];
      const quietBefore = this.quiet.now > 0;
      this.silence.step(rel <= SILENCE_DB || slotDb <= SILENCE_FLOOR_DB);
      this.quiet.step(rel <= QUIET_DB || slotDb <= SILENCE_FLOOR_DB);
      if (this.quiet.now > 0 && !quietBefore) {
        this.levelBeforeQuiet = total(4, 36) - toDb4(peakTotal);
        this.shapeBefore.set(this.usualShape);
      }
      const shape = this.shapeNow();
      if (this.quiet.now === 0) {
        this.shapeSlots++;
        const rate = 1 / Math.min(this.shapeSlots, SHAPE_TAU_SLOTS);
        for (let b = 0; b < BANDS4; b++) this.usualShape[b] += (shape[b] - this.usualShape[b]) * rate;
      }
      const distance = (reference) => {
        let sum = 0;
        for (let b = 0; b < BANDS4; b++) sum += (shape[b] - reference[b]) ** 2;
        return Math.sqrt(sum / BANDS4);
      };
      f[i++] = this.silence.now;
      f[i++] = this.silence.last;
      f[i++] = this.silence.since;
      f[i++] = this.quiet.now;
      f[i++] = this.quiet.last;
      f[i++] = this.quiet.since;
      f[i++] = this.quiet.since < RUN_CAP_S || this.quiet.now > 0 ? this.levelBeforeQuiet : 0;
      f[i++] = this.quiet.since < RUN_CAP_S && this.shapeSlots > 0 ? distance(this.shapeBefore) : 0;
      f[i++] = distance(this.usualShape);
      gridColumns(this.grid, this.gridT, f, i);
      return f;
    };
  }
};

// src/sections/section-model.ts
var walk = (tree, x) => {
  let node = tree[0];
  while (node.length === 4) node = tree[(x[node[0]] ?? 0) <= node[1] ? node[2] : node[3]];
  return node[0];
};
var boosterScores = (booster, x, out) => {
  const k = booster.treesPerIteration;
  out.length = k;
  for (let c = 0; c < k; c++) out[c] = booster.baseline[c] ?? 0;
  booster.trees.forEach((tree, i) => {
    out[i % k] += walk(tree, x);
  });
  return out;
};
var softmaxInPlace = (scores) => {
  const top = Math.max(...scores);
  let sum = 0;
  scores.forEach((score, i) => {
    scores[i] = Math.exp(score - top);
    sum += scores[i];
  });
  scores.forEach((score, i) => {
    scores[i] = score / sum;
  });
  return scores;
};

// src/sections/tick-recorder.ts
var BANDS5 = 5;
var TickRecorder = class {
  constructor(capacity) {
    this.capacity = capacity;
    this.head = 0;
    this.size = 0;
    this.push = (t, power, beats, bpm = null) => {
      this.times[this.head] = t;
      for (let b = 0; b < BANDS5; b++) this.power[this.head * BANDS5 + b] = power[b] ?? 0;
      this.beats[this.head] = Math.min(255, beats);
      this.bpm[this.head] = bpm ?? NaN;
      this.head = (this.head + 1) % this.capacity;
      this.size = Math.min(this.size + 1, this.capacity);
    };
    /** The recorded ticks, oldest first, as new objects (for an export or a test, not every frame). */
    this.toTicks = () => {
      const start = (this.head - this.size + this.capacity) % this.capacity;
      return Array.from({ length: this.size }, (_, i) => {
        const at = (start + i) % this.capacity;
        const bpm = this.bpm[at];
        return {
          t: this.times[at],
          power: Array.from(this.power.subarray(at * BANDS5, at * BANDS5 + BANDS5)),
          beats: this.beats[at],
          bpm: Number.isNaN(bpm) ? null : bpm
        };
      });
    };
    this.clear = () => {
      this.head = 0;
      this.size = 0;
    };
    this.times = new Float64Array(capacity);
    this.power = new Float32Array(capacity * BANDS5);
    this.beats = new Uint8Array(capacity);
    this.bpm = new Float32Array(capacity);
  }
  get length() {
    return this.size;
  }
};

// src/tempo/tempo-change.ts
var DEFAULT_TEMPO_CHANGE = {
  minChange: 0.05,
  harmonicTolerance: 0.03,
  holdMs: 4e3,
  follow: 0.05
};
var HARMONICS = [2, 0.5, 1.5, 2 / 3, 4 / 3, 3 / 4];
var TempoChangeCue = class {
  constructor(options = DEFAULT_TEMPO_CHANGE) {
    this.options = options;
    this.songBpm = null;
    this.changedSince = null;
    /**
     * One reading (the BPM shown now, or null for none). Returns true while a different tempo has held for `holdMs`. While `armed` is false (the
     * song has only just started) whatever is shown becomes the song's tempo: the tracker is still settling on it, or still showing the last song's.
     */
    this.push = (t, bpm, armed) => {
      if (bpm === null) {
        this.changedSince = null;
        return false;
      }
      if (this.songBpm === null || !armed) {
        this.songBpm = bpm;
        this.changedSince = null;
        return false;
      }
      const ratio = bpm / this.songBpm;
      if (Math.abs(ratio - 1) <= this.options.minChange) {
        this.songBpm += (bpm - this.songBpm) * this.options.follow;
        this.changedSince = null;
        return false;
      }
      if (HARMONICS.some((h) => Math.abs(ratio / h - 1) <= this.options.harmonicTolerance)) {
        this.changedSince = null;
        return false;
      }
      this.changedSince ?? (this.changedSince = t);
      return t - this.changedSince >= this.options.holdMs;
    };
    /** The song's tempo, as the cue knows it (null before any). */
    this.getSongBpm = () => this.songBpm;
    this.reset = () => {
      this.songBpm = null;
      this.changedSince = null;
    };
  }
};

// src/sections/sections.ts
var DEFAULT_TUNING = {
  dropThreshold: 0.3,
  dropContextThreshold: 0.5,
  turnaroundDropThreshold: null,
  turnaroundDropWindowMs: 2e3,
  fillDropThreshold: null,
  stopTotalDb: -10,
  stopBassDb: -15,
  stopSlots: 2,
  turnaroundAfterBuildupMs: 250,
  turnaroundMaxMs: 6e3,
  turnaroundLeaveDb: -6,
  tempoMinChange: DEFAULT_TEMPO_CHANGE.minChange,
  tempoHarmonicTolerance: DEFAULT_TEMPO_CHANGE.harmonicTolerance,
  tempoHoldMs: DEFAULT_TEMPO_CHANGE.holdMs,
  outroBoundaryThreshold: 0.7,
  outroWindowMs: 2e4,
  phraseLineBeats: 2,
  phraseLineDropOffset: 0,
  offPhraseDropOffset: 0,
  phraseLineMinConfidence: 0
};
var HISTORY_MS2 = 12e4;
var RECORDING_TICKS = 48e3;
var SMOOTH_S = 0.5;
var BUILDUP_IN = 0.3;
var BUILDUP_OUT = 0.2;
var BREAK_IN = 0.3;
var BREAK_OUT = 0.25;
var ENTER_SLOTS = 2;
var SWITCH_MARGIN = 0.15;
var DROP_CONTEXT_MS = 1e3;
var DROP_REFRACTORY_MS = 6e3;
var NO_DROP_BEFORE_MS = 8e3;
var DROP_SECTION_MAX_MS = 64e3;
var BUILDUP_TYPICAL_MS = 16e3;
var BOUNDARY_THRESHOLD = 0.9;
var MIN_SONG_MS = 45e3;
var SILENCE_NEW_SONG_S = 6;
var SILENCE_SHOWN_S = 1;
var SONG_MIN_BEATS = 6;
var SONG_CONFIRM_MS = 8e3;
var SONG_CONFIRM_WINDOW_MS = 8e3;
var SONG_CONFIRM_BEATS = 8;
var SONG_CONFIRM_CONSISTENCY = 0.5;
var SONG_CONFIRM_CHECK_SLOTS = 8;
var SONG_LOST_MS = 25e3;
var SONG_LOST_BEATS = 2;
var BEAT_MEMORY_MS = 3e4;
var INTRO_MAX_MS = 6e4;
var OUTRO_MIN_SONG_MS = 15e4;
var OUTRO_LEVEL_DB = -10;
var OUTRO_SLOPE_DB_S = -0.3;
var OUTRO_LEAVE_DB = -6;
var feature = (name) => {
  const index = FEATURE_NAMES.indexOf(name);
  if (index < 0) throw new Error(`section model: unknown feature ${name}`);
  return index;
};
var F_REL_TOTAL = feature("relTotal");
var F_SLOPE16_MID = feature("slope16_mid");
var F_SLOPE16_LO = feature("slope16_lo");
var F_SILENCE_NOW = feature("silenceNow");
var F_GRID_LOCKED = feature("gridLocked");
var F_INTO_PHRASE = feature("beatsIntoPhrase");
var F_PHRASE_CONFIDENCE = feature("phraseConfidence");
var BEATS_PER_PHRASE2 = 32;
var checkModel = (model) => {
  if (model.features.length > FEATURE_COUNT || model.features.some((name, i) => name !== FEATURE_NAMES[i])) {
    throw new Error("section model: trained on different features than section-features.ts computes; retrain it");
  }
  return model;
};
var clamp01 = (value) => Math.min(1, Math.max(0, value));
var toDb5 = (value) => 20 * Math.log10(Math.max(value, 1e-3));
var _SectionTracker = class _SectionTracker {
  /**
   * With no `model` the tracker idles (pushes are ignored, the state stays `quiet`) until `setModel`: the shipped model is a lazy chunk
   * (`loadSectionModel`), so nothing here pays for it until it is wanted. `tuning` is for evaluating variants offline and for tests.
   */
  constructor(model = null, tuning = {}) {
    this.features = new SectionFeatures();
    this.slots = [];
    this.recording = new TickRecorder(RECORDING_TICKS);
    this.beatTimes = [];
    this.lastT = null;
    this.sums = { total: 0, low: 0, mid: 0, high: 0 };
    this.frames = 0;
    this.beats = 0;
    // Model state.
    this.scores = [];
    this.smoothed = [1, 0, 0];
    this.smoothedReady = false;
    this.memoryBuild = [];
    this.memoryBreak = [];
    this.stage2Input = new Float64Array(0);
    this.model = null;
    // Decoder state.
    this.decoded = "groove";
    this.sectionStart = 0;
    this.shownSection = "quiet";
    this.shownStart = 0;
    this.buildRun = 0;
    this.breakRun = 0;
    this.lastDrop = -Infinity;
    this.lastSetup = -Infinity;
    this.lastBuildup = -Infinity;
    this.turnaroundStart = null;
    this.lastTurnaroundEnd = -Infinity;
    this.lastFillEnd = -Infinity;
    this.stopRun = 0;
    this.phraseOffset = 0;
    this.dropCount = 0;
    this.hadBuildupOrDrop = false;
    this.outro = false;
    this.lastOutro = -Infinity;
    // Song state.
    this.songStart = null;
    this.songIndex = 1;
    this.songConfirmed = false;
    this.confirmSlots = 0;
    this.beatsThisSong = 0;
    this.silenceBoundary = false;
    this.bpm = null;
    this.state = _SectionTracker.emptyState();
    /** Starts the tracker on `model`. Frames pushed before it were ignored. */
    this.setModel = (model) => {
      this.model = checkModel(model);
      this.stage2Input = new Float64Array(model.features.length + 3 + model.memorySeconds.length * 4);
    };
    this.push = ({ t, levels, beat, bpm = null, grid = null }) => {
      if (!this.model) return;
      if (this.lastT !== null && t - this.lastT > HISTORY_MS2) this.startSong(t, this.beatsThisSong >= SONG_MIN_BEATS, false);
      this.lastT = t;
      this.bpm = bpm;
      const bass = levels[0] ?? 0;
      const lo = levels[1] ?? 0;
      const mid = levels[2] ?? 0;
      const hi = levels[3] ?? 0;
      const air = levels[4] ?? 0;
      this.sums.low += (bass + lo) / 2;
      this.sums.mid += mid;
      this.sums.high += (hi + air) / 2;
      this.sums.total += (bass + lo + mid + hi + air) / 5;
      this.frames++;
      if (beat) {
        this.beats++;
        this.beatsThisSong++;
        this.beatTimes.push(t);
      }
      const features = this.features;
      const ticks = features.ticks;
      const row = features.push(t, levels, beat, grid);
      if (features.ticks !== ticks) {
        const { power, beats } = features.getLastTick();
        this.record(t, power, beats);
      }
      if (row) this.closeSlot(t, row);
    };
    /** Replays one recorded tick (see getRecording): the same path as live frames from the tick on. */
    this.pushTick = ({ t, power, beats, bpm = null }) => {
      if (!this.model) return;
      if (this.lastT !== null && t - this.lastT > HISTORY_MS2) this.startSong(t, this.beatsThisSong >= SONG_MIN_BEATS, false);
      this.lastT = t;
      this.bpm = bpm;
      const level = power.map((p) => Math.sqrt(p));
      this.sums.low += ((level[0] ?? 0) + (level[1] ?? 0)) / 2;
      this.sums.mid += level[2] ?? 0;
      this.sums.high += ((level[3] ?? 0) + (level[4] ?? 0)) / 2;
      this.sums.total += level.reduce((sum, v) => sum + v, 0) / 5;
      this.frames++;
      this.beats += beats;
      this.beatsThisSong += beats;
      for (let b = 0; b < beats; b++) this.beatTimes.push(t);
      this.record(t, power, beats);
      const row = this.features.tick(power, beats);
      if (row) this.closeSlot(t, row);
    };
    this.getState = () => this.state;
    /** Every 50 ms tick of the last 40 minutes at most, oldest first. Builds the list each call: for an export, not every frame. */
    this.getRecording = () => this.recording.toTicks();
    /** The closed slots of the last two minutes, oldest first. Not a copy: read it where it is called. */
    this.getHistory = () => this.slots;
    this.reset = () => {
      this.features = new SectionFeatures();
      this.slots.length = 0;
      this.recording.clear();
      this.beatTimes = [];
      this.lastT = null;
      this.bpm = null;
      this.tempoCue?.reset();
      this.sums = { total: 0, low: 0, mid: 0, high: 0 };
      this.frames = 0;
      this.beats = 0;
      this.songIndex = 1;
      this.startSong(0, false, false);
      this.songStart = null;
      this.state = _SectionTracker.emptyState();
    };
    this.record = (t, power, beats) => {
      this.recording.push(t, power, beats, this.bpm);
    };
    this.closeSlot = (t, row) => {
      const frames = Math.max(this.frames, 1);
      const slot = {
        t,
        total: this.sums.total / frames,
        low: this.sums.low / frames,
        mid: this.sums.mid / frames,
        high: this.sums.high / frames,
        beats: this.beats,
        section: this.shownSection
      };
      this.sums = { total: 0, low: 0, mid: 0, high: 0 };
      this.frames = 0;
      this.beats = 0;
      this.slots.push(slot);
      const oldest = this.slots.findIndex((s) => t - s.t <= HISTORY_MS2);
      if (oldest > 0) this.slots.splice(0, oldest);
      const oldestBeat = this.beatTimes.findIndex((time) => t - time <= BEAT_MEMORY_MS);
      if (oldestBeat > 0) this.beatTimes.splice(0, oldestBeat);
      else if (oldestBeat < 0) this.beatTimes = [];
      this.songStart ?? (this.songStart = t);
      const [pBuild, pBreak, pDrop, pBoundary] = this.runModel(row);
      const silence = row[F_SILENCE_NOW];
      if (silence >= SILENCE_NEW_SONG_S && this.beatsThisSong >= SONG_MIN_BEATS) this.silenceBoundary = true;
      const settled = t - this.songStart >= MIN_SONG_MS;
      const tempoChanged = this.tempoCue?.push(t, this.bpm, settled) ?? false;
      if (this.silenceBoundary && silence === 0) {
        this.startSong(t, true, false);
      } else if ((pBoundary >= this.boundaryThreshold(t) || tempoChanged) && settled) {
        this.startSong(t, this.beatsThisSong >= SONG_MIN_BEATS, true);
      } else {
        this.trackStop(t);
        this.phraseOffset = this.phraseLineOffset(row);
        this.decode(t, pBuild, pBreak, pDrop);
      }
      this.checkSongPlaying(t);
      const shown = this.show(t, row, silence);
      if (shown !== this.shownSection) {
        this.shownSection = shown;
        this.shownStart = t;
      }
      slot.section = shown;
      const confidence = shown === "buildup" || shown === "turnaround" ? this.smoothed[1] : shown === "break" ? this.smoothed[2] : 1;
      this.state = {
        section: shown,
        intensity: this.intensity(t),
        buildupProgress: shown === "buildup" ? clamp01((t - this.sectionStart) / BUILDUP_TYPICAL_MS) : 0,
        sinceMs: t - this.shownStart,
        songIndex: this.songIndex,
        songMs: this.songConfirmed && this.songStart !== null ? t - this.songStart : null,
        dropCount: this.dropCount,
        sinceDropMs: Number.isFinite(this.lastDrop) ? t - this.lastDrop : null,
        confidence: Math.round(confidence * 100) / 100
      };
    };
    // Stage 1 (build, break), its short memory, stage 2 (drop) and the boundary model. Returns [build, break, drop, boundary].
    this.runModel = (row) => {
      const { model } = this;
      if (!model) return [0, 0, 0, 0];
      const p1 = softmaxInPlace(boosterScores(model.stage1, row, this.scores));
      const [pOther = 1, pBuild = 0, pBreak = 0] = p1;
      const alpha = this.smoothedReady ? 1 - Math.exp(-SLOT_MS / 1e3 / SMOOTH_S) : 1;
      this.smoothed[0] += (pOther - this.smoothed[0]) * alpha;
      this.smoothed[1] += (pBuild - this.smoothed[1]) * alpha;
      this.smoothed[2] += (pBreak - this.smoothed[2]) * alpha;
      this.smoothedReady = true;
      this.memoryBuild.push(pBuild);
      this.memoryBreak.push(pBreak);
      const longest = Math.max(...model.memorySeconds) * 4;
      if (this.memoryBuild.length > longest) {
        this.memoryBuild.shift();
        this.memoryBreak.shift();
      }
      const input = this.stage2Input;
      const count = model.features.length;
      input.set(row.subarray(0, count), 0);
      input[count] = pOther;
      input[count + 1] = pBuild;
      input[count + 2] = pBreak;
      let at = count + 3;
      model.memorySeconds.forEach((seconds) => {
        const window = seconds * 4;
        for (const memory of [this.memoryBuild, this.memoryBreak]) {
          let sum = 0;
          let top = 0;
          const from = Math.max(0, memory.length - window);
          for (let k = from; k < memory.length; k++) {
            sum += memory[k];
            top = Math.max(top, memory[k]);
          }
          input[at++] = sum / (memory.length - from);
          input[at++] = top;
        }
      });
      const pDrop = sigmoid(boosterScores(model.stage2, input, this.scores)[0]);
      const pBoundary = model.boundary ? sigmoid(boosterScores(model.boundary, row, this.scores)[0]) : 0;
      return [this.smoothed[1], this.smoothed[2], pDrop, pBoundary];
    };
    // Stops, and the turnaround: a stop during a buildup or just after one, until the music comes back, the drop lands or it lasts too long.
    this.trackStop = (t) => {
      const { total, bass } = this.features.getLastSlot();
      const tune = this.tuning;
      if (this.decoded === "buildup") this.lastBuildup = t;
      if (this.turnaroundStart !== null) {
        if (total > tune.turnaroundLeaveDb) {
          this.turnaroundStart = null;
          this.lastTurnaroundEnd = t;
        } else if (t - this.turnaroundStart > tune.turnaroundMaxMs) {
          this.turnaroundStart = null;
        }
        return;
      }
      const stopped = total <= tune.stopTotalDb && bass <= tune.stopBassDb;
      if (!stopped && this.stopRun >= tune.stopSlots) this.lastFillEnd = t;
      this.stopRun = stopped ? this.stopRun + 1 : 0;
      if (this.stopRun >= tune.stopSlots && t - this.lastBuildup <= tune.turnaroundAfterBuildupMs && t - this.lastDrop >= DROP_REFRACTORY_MS) {
        this.turnaroundStart = t - (this.stopRun - 1) * SLOT_MS;
        this.stopRun = 0;
      }
    };
    // How much the drop threshold moves for where the grid puts this slot in the 8-bar phrase (0 with no locked grid).
    this.phraseLineOffset = (row) => {
      const tune = this.tuning;
      if (row[F_GRID_LOCKED] <= 0 || row[F_PHRASE_CONFIDENCE] < tune.phraseLineMinConfidence) return 0;
      const into = row[F_INTO_PHRASE];
      return Math.min(into, BEATS_PER_PHRASE2 - into) <= tune.phraseLineBeats ? tune.phraseLineDropOffset : tune.offPhraseDropOffset;
    };
    this.dropThreshold = (t) => this.baseDropThreshold(t) + this.phraseOffset;
    this.baseDropThreshold = (t) => {
      const tune = this.tuning;
      const turnaround = this.turnaroundStart !== null || t - this.lastTurnaroundEnd <= tune.turnaroundDropWindowMs;
      if (turnaround && tune.turnaroundDropThreshold !== null) return tune.turnaroundDropThreshold;
      if (t - this.lastFillEnd <= tune.turnaroundDropWindowMs && tune.fillDropThreshold !== null) return tune.fillDropThreshold;
      return t - this.lastSetup <= DROP_CONTEXT_MS ? tune.dropContextThreshold : tune.dropThreshold;
    };
    // The state machine over the smoothed probabilities. Mirrors decode.py (which has no turnaround).
    this.decode = (t, pBuild, pBreak, pDrop) => {
      const songAge = t - (this.songStart ?? t);
      if (this.decoded === "buildup" || this.decoded === "break") this.lastSetup = t;
      const threshold = this.dropThreshold(t);
      if (pDrop >= threshold && t - this.lastDrop >= DROP_REFRACTORY_MS && songAge >= NO_DROP_BEFORE_MS) {
        this.turnaroundStart = null;
        this.lastDrop = t;
        this.dropCount++;
        this.hadBuildupOrDrop = true;
        this.enter("drop", t);
        this.buildRun = 0;
        this.breakRun = 0;
        return;
      }
      this.buildRun = pBuild >= BUILDUP_IN ? this.buildRun + 1 : 0;
      this.breakRun = pBreak >= BREAK_IN ? this.breakRun + 1 : 0;
      if (this.decoded === "buildup" && pBuild < BUILDUP_OUT) this.enter(this.afterSetup(t), t);
      else if (this.decoded === "break" && pBreak < BREAK_OUT) this.enter(this.afterSetup(t), t);
      if (this.decoded === "groove" || this.decoded === "drop") {
        if (pBuild >= pBreak) {
          if (this.buildRun >= ENTER_SLOTS) this.enter("buildup", t);
        } else if (this.breakRun >= ENTER_SLOTS) {
          this.enter("break", t);
        }
      } else if (this.decoded === "break" && this.buildRun >= ENTER_SLOTS && pBuild > pBreak) {
        this.enter("buildup", t);
      } else if (this.decoded === "buildup" && this.breakRun >= ENTER_SLOTS && pBreak > pBuild + SWITCH_MARGIN) {
        this.enter("break", t);
      }
      if (this.decoded === "buildup") this.hadBuildupOrDrop = true;
      if (this.decoded === "drop" && t - this.sectionStart >= DROP_SECTION_MAX_MS) this.enter("groove", t);
    };
    this.boundaryThreshold = (t) => {
      const { outroBoundaryThreshold, outroWindowMs } = this.tuning;
      return outroBoundaryThreshold !== null && t - this.lastOutro <= outroWindowMs ? outroBoundaryThreshold : BOUNDARY_THRESHOLD;
    };
    // A buildup or break that ends without a drop goes back to the drop it interrupted (if that was recent) or to groove.
    this.afterSetup = (t) => t - this.lastDrop < DROP_SECTION_MAX_MS ? "drop" : "groove";
    this.enter = (section, t) => {
      if (section === this.decoded) return;
      this.decoded = section;
      this.sectionStart = t;
    };
    // What is shown: the decoded section, with the song-level rules on top.
    this.show = (t, row, silence) => {
      if (!this.songConfirmed) return "quiet";
      if (this.turnaroundStart !== null) return "turnaround";
      if (silence >= SILENCE_SHOWN_S) return "quiet";
      const songAge = t - (this.songStart ?? t);
      const level = row[F_REL_TOTAL];
      const falling = (row[F_SLOPE16_MID] + row[F_SLOPE16_LO]) / 2 <= OUTRO_SLOPE_DB_S;
      if (this.outro && level >= OUTRO_LEAVE_DB) this.outro = false;
      if (!this.outro && this.dropCount > 0 && songAge >= OUTRO_MIN_SONG_MS && level <= OUTRO_LEVEL_DB && falling && this.decoded !== "buildup") {
        this.outro = true;
      }
      if (this.outro) {
        this.lastOutro = t;
        return "outro";
      }
      if (!this.hadBuildupOrDrop && songAge < INTRO_MAX_MS && this.decoded !== "buildup") return "intro";
      return this.decoded;
    };
    // A song starts: features, decoder and clock start over. `counts` is whether the song that just ended was a real song.
    this.startSong = (t, counts, continuous) => {
      if (counts) this.songIndex++;
      this.features = new SectionFeatures();
      this.songStart = t;
      this.songConfirmed = continuous && this.songConfirmed;
      this.confirmSlots = 0;
      this.beatsThisSong = 0;
      this.silenceBoundary = false;
      this.smoothedReady = false;
      this.memoryBuild.length = 0;
      this.memoryBreak.length = 0;
      this.decoded = "groove";
      this.sectionStart = t;
      this.buildRun = 0;
      this.breakRun = 0;
      this.lastDrop = -Infinity;
      this.lastSetup = -Infinity;
      this.lastBuildup = -Infinity;
      this.turnaroundStart = null;
      this.lastTurnaroundEnd = -Infinity;
      this.lastFillEnd = -Infinity;
      this.stopRun = 0;
      this.dropCount = 0;
      this.hadBuildupOrDrop = false;
      this.outro = false;
      this.lastOutro = -Infinity;
    };
    // A song is playing when a regular beat has been going: enough beats lately and a steady tempo. A fan, a keyboard or one-off noise has neither.
    this.checkSongPlaying = (t) => {
      this.confirmSlots++;
      if (this.confirmSlots < SONG_CONFIRM_CHECK_SLOTS) return;
      this.confirmSlots = 0;
      if (this.songStart === null) return;
      if (this.songConfirmed) {
        const lately = this.beatTimes.filter((time) => t - time <= SONG_LOST_MS).length;
        if (lately < SONG_LOST_BEATS) this.songConfirmed = false;
        return;
      }
      if (t - this.songStart < SONG_CONFIRM_MS) return;
      const recent = this.beatTimes.filter((time) => t - time <= SONG_CONFIRM_WINDOW_MS);
      if (recent.length < SONG_CONFIRM_BEATS) return;
      const reading = estimateTempo(recent);
      this.songConfirmed = reading !== null && reading.consistency >= SONG_CONFIRM_CONSISTENCY;
    };
    this.intensity = (now) => {
      let recent = 0;
      let count = 0;
      let peak = 0;
      for (let i = this.slots.length - 1; i >= 0; i--) {
        const slot = this.slots[i];
        const age = now - slot.t;
        if (age >= 6e4) break;
        if (age < 2e3) {
          recent += slot.total;
          count++;
        }
        peak = Math.max(peak, slot.total);
      }
      if (count === 0 || peak <= 0) return 0;
      return clamp01((toDb5(recent / count) - toDb5(peak) + 18) / 18);
    };
    if (model) this.setModel(model);
    this.tuning = { ...DEFAULT_TUNING, ...tuning };
    const { tempoMinChange, tempoHarmonicTolerance, tempoHoldMs } = this.tuning;
    this.tempoCue = tempoMinChange === null ? null : new TempoChangeCue({ ...DEFAULT_TEMPO_CHANGE, minChange: tempoMinChange, harmonicTolerance: tempoHarmonicTolerance, holdMs: tempoHoldMs });
  }
};
_SectionTracker.emptyState = () => ({
  section: "quiet",
  intensity: 0,
  buildupProgress: 0,
  sinceMs: 0,
  songIndex: 1,
  songMs: null,
  dropCount: 0,
  sinceDropMs: null,
  confidence: 1
});
var SectionTracker = _SectionTracker;

// src/sections/load-model.ts
var loading = null;
var loadSectionModel = () => {
  loading ?? (loading = import("./section-model-AGLOTFIA.js").then(({ default: data }) => data));
  return loading;
};

// src/sections/section-log.ts
var TICK_MS2 = 50;
var buildSectionLog = (ticks, savedAt = /* @__PURE__ */ new Date()) => ({
  version: 2,
  tickMs: TICK_MS2,
  savedAt: savedAt.toISOString(),
  ticks
});

// src/drums/drum-hit-model.json
var drum_hit_model_default = { kinds: ["kick", "hat", "snare", "clap"], features: ["rise_bass", "rise_lo", "rise_mid", "rise_hi", "rise_air", "level_bass", "level_lo", "level_mid", "level_hi", "level_air", "share_bass", "share_lo", "share_mid", "share_hi", "share_air", "size", "overBed_bass", "overBed_lo", "overBed_mid", "overBed_hi", "overBed_air", "edge_bass", "edge_lo", "edge_mid", "edge_hi", "edge_air", "peakOverBed_bass", "peakOverBed_lo", "peakOverBed_mid", "peakOverBed_hi", "peakOverBed_air", "peakShare_bass", "peakShare_lo", "peakShare_mid", "peakShare_hi", "peakShare_air"], mean: [4.578744, 5.908403, 5.304455, 5.859049, 6.109023, 0.553943, 0.527568, 0.530663, 0.53535, 0.535199, -2.111954, -2.218974, -2.705181, -2.916195, -3.251603, -0.462394, -1.805664, -1.763275, -1.82186, -1.708472, -1.579741, 0.390494, 0.550621, 0.509017, 0.483594, 0.488054, -1.403215, -0.41198, -0.434885, -0.370004, -0.340724, -2.407651, -1.565826, -2.016351, -2.275873, -2.710733], scale: [10.170117, 10.391669, 9.871806, 10.483859, 11.702602, 0.288827, 0.263788, 0.272813, 0.315685, 0.327391, 2.573297, 2.563137, 2.598071, 2.61335, 2.649014, 2.009272, 3.654512, 3.391496, 3.186813, 3.158041, 3.061001, 0.487861, 0.497431, 0.499919, 0.499731, 0.499857, 3.492241, 2.821401, 2.621218, 2.610242, 2.595264, 2.65062, 2.229434, 2.18881, 2.282433, 2.401665], hidden: { weights: [[0.21447, -3757e-6, -0.062546, 0.23523, -0.037274, 0.096401, -1423e-6, -0.118931, 0.106883, 0.13787, -0.777934, 0.116216, 0.095162, -0.342606, -0.069122, 0.046109, -0.573273, -0.335211, -0.152818, -0.525782, -0.095612, 0.10275, 0.06896, -0.030055, 5131e-6, -0.010577, 0.047127, -0.097267, 0.059094, -0.101908, 0.269788, -0.307038, 0.039788, -0.083358, -0.250828, -0.10903], [0.0403, -0.022838, -0.010867, 0.208307, -0.09435, 0.011371, 0.403044, 0.82246, 0.119245, -0.139197, 0.161922, -0.018716, -0.023252, 0.168811, -0.067699, -0.104569, -0.124167, -0.281307, -0.425918, -0.167121, 0.085358, -0.033813, 0.046527, 0.150495, 0.139785, 0.041395, -0.026875, -0.014743, -0.098943, 0.010393, 0.251185, -6611e-6, 0.031556, 0.111222, 0.088491, -0.242679], [-0.173097, 0.240935, 0.291166, 0.24814, 0.166397, 0.366472, -0.471905, 16e-6, -0.033499, 0.025073, -0.170432, 0.030343, 0.048876, 0.050773, -0.030715, 0.15637, 0.053967, 0.449187, -0.017329, -0.079585, -0.031801, -0.286747, -0.027312, 0.091815, 0.202897, 0.14419, -4034e-6, -0.013862, -0.279852, -0.386835, -0.272679, 0.059004, -0.304321, 0.116474, 0.079115, 0.047709], [0.292868, 0.858823, 0.391459, 0.361152, 0.659533, -0.062143, 0.067596, 0.254741, -0.026235, 0.075829, 0.085157, -0.137154, 0.036514, 0.254149, 0.212142, 0.284052, 4853e-6, -0.147621, -0.44, -0.324313, -0.494355, -0.039158, 0.20114, 0.179139, 0.196222, 0.222019, 0.036181, 0.195801, -0.127194, -0.139294, -0.289604, -0.219273, -0.093032, 0.116353, 0.182182, 0.172646], [0.032096, 0.121608, -0.013069, 0.207652, 0.260992, -0.319999, -0.116297, -0.14896, 0.228392, 8255e-6, 0.307077, -0.664488, -0.152359, 0.044757, 0.064699, -0.258137, -0.429302, -0.44465, -0.020519, -0.258475, -0.378955, 0.017742, -0.147515, -0.039871, 0.02434, 0.071134, -0.279575, 0.181002, 0.195451, -0.044985, -0.303823, 0.349598, -0.063058, -0.125292, 0.157601, 0.036141], [-0.303894, 0.126465, 0.040759, 0.095808, 0.114122, -0.029844, 0.03971, 0.026523, -0.172554, 0.019567, 0.860537, -0.119265, 0.154075, 0.284404, 0.019881, -0.094274, 0.411866, -0.277711, -0.252723, -0.146896, -0.217571, -0.054871, 0.037656, 0.034338, 0.027929, -0.03407, 0.233672, 6682e-6, -0.076152, 0.012722, 0.01649, 0.279274, -0.05833, 0.100988, 0.199498, -9806e-6], [0.157573, -0.113619, 0.440418, -0.073931, 0.036635, -0.02718, -0.380906, 0.036945, 0.139434, -0.238157, -0.12485, 0.532305, 0.378273, 0.44223, 0.212917, -0.405677, -0.040697, -0.206947, -0.124624, -0.111125, -0.025498, 0.159517, -0.414786, -0.095157, -0.087464, -0.11116, 0.100113, -0.506534, -0.213847, -0.268985, -0.06409, -0.088982, 0.100552, 0.185713, 0.171565, 0.026157], [0.024938, 0.194694, 0.115874, 0.230612, 0.178056, -4705e-6, -0.116832, 0.076561, -0.050357, 0.051629, -0.029015, 0.214863, 0.276857, 0.130689, -1.276681, -0.530134, 0.094969, -0.295952, -0.339371, -0.272235, -0.647606, 0.018847, -0.036321, 0.125093, 0.016885, 0.034655, 0.227745, -0.185934, -0.160016, 0.021946, 0.040818, -0.260179, -0.014976, 0.145342, 0.085559, -0.981398], [-0.158298, 0.280139, -0.209762, -0.263891, -0.410872, 0.207443, -0.049829, 0.293458, 0.230364, 0.210929, 0.077516, -0.253618, 0.281007, 0.046424, 0.162396, -0.039028, 1434e-6, 0.239402, -0.650237, -0.13808, -0.038845, 0.156692, -0.010199, 0.12108, 0.075351, 0.015375, 0.039589, 0.481406, -0.359416, 0.120627, 0.154153, -0.136897, -0.358446, 0.532157, 0.077503, 0.105683], [0.038894, 0.306492, -0.30628, -0.159288, 0.443522, 0.036837, -0.050563, -0.096134, 0.029431, -0.1071, -0.078329, 0.444508, -0.666464, 0.036669, 0.364947, -0.028364, 0.082929, -0.546284, 0.60477, 0.121883, -0.359849, 0.113981, 0.027532, -0.015825, -0.017033, -0.084861, 0.029091, -0.694689, 0.577277, -0.02969, -0.402495, -5086e-6, 0.637698, -0.802293, 0.01007, 0.588444], [0.142797, 0.080908, 0.011602, 0.187377, -0.470046, -0.032034, -0.095493, -0.202283, -0.016194, -0.265227, -0.048641, 0.184627, 0.169114, -0.093074, -0.762687, -0.228857, 0.018143, -0.064118, -0.010768, 0.056951, 0.754643, 0.046372, -0.138553, -0.063037, 0.014704, 0.040614, -0.080895, -0.349394, -0.276902, -0.044379, 0.694674, 0.124152, 0.227831, 0.251706, 0.115726, -0.718018], [-0.078642, 0.093607, 0.20369, 0.10657, -0.04453, 0.098974, 0.049787, 511e-6, -0.76199, -0.28285, -0.045587, -0.112418, -0.134539, -0.197804, 0.188875, -0.052212, 0.117426, 0.02224, 0.237263, 0.121425, -0.314748, -0.015618, 0.164656, 0.163001, 0.019581, 5078e-6, 0.086418, 0.01694, 0.227952, 0.149076, -0.3768, -0.067686, -0.112358, -0.202354, -0.195431, 0.229466], [-0.11684, 0.186039, -0.150692, 0.204434, -0.260221, 0.118877, -0.017985, -0.456735, 0.890159, 0.646726, -558e-5, 0.204506, -0.271535, 0.036245, 0.030566, -0.118297, 0.036003, -0.200987, 0.126677, -0.258629, 0.051258, 5123e-6, -0.036352, 0.084378, -0.043251, -0.078092, 0.122833, -0.18276, 0.462143, 0.036437, 0.039827, -0.136209, 0.020716, -0.247545, 0.158839, -0.256753], [-0.113444, -0.244911, 0.070666, 0.100918, -0.138946, -0.097578, -0.052979, 0.252424, 0.114567, 0.243374, 0.036588, 0.013636, -0.080613, -0.011609, -0.158649, 0.070696, -0.120056, -0.422376, -0.61839, -0.38682, -0.17682, -0.093437, 0.226032, 0.318795, 0.097027, 0.043949, 0.014097, -0.201432, -0.297941, -0.071947, 0.141484, 0.055982, 0.208739, 0.249707, 0.249609, 0.022659], [0.171983, 0.218288, -0.094767, 0.09698, -0.11498, -0.456157, 0.039087, -0.050796, -0.081521, -0.208342, 4659e-6, -0.020905, -698e-5, 0.138145, 0.085304, -0.125606, 6572e-6, -0.499316, 0.082803, 0.076333, 0.481926, 0.118244, 0.281405, 0.083725, -0.126997, -0.305895, 0.041828, -0.387316, 0.041346, -0.083624, 0.179951, 0.092418, 0.295143, -0.028643, 553e-5, -0.279499], [-0.029808, -0.042494, -0.085727, 0.068075, -0.218398, -0.12136, 0.068534, 0.085593, -0.19172, -0.787222, 0.125748, 0.02457, -0.039338, 0.188242, -0.094854, 0.090809, -0.113455, -0.155083, 0.09963, -0.060816, 0.601461, -0.040935, 0.027681, -0.066493, -0.036074, 0.271369, -0.119928, 0.082, 0.192777, -0.0525, 0.439772, 7482e-6, 0.233569, -0.097734, 0.108388, -0.520706], [0.133894, 0.042077, 0.015417, -0.014098, -0.158424, 0.163668, -0.27907, 0.023562, 0.052128, -0.033874, 0.081424, 0.272969, 0.146741, 0.352237, 0.084832, -0.112183, 0.020352, -0.256813, -0.282599, -0.397097, -0.302199, 0.046, -0.106969, 4747e-6, -0.036991, 7704e-6, 0.065577, -0.074736, 0.026177, -0.256488, -0.270506, -0.255005, 0.1434, 0.141804, 0.20374, -0.246643], [0.044638, -0.104913, 0.227569, 0.149385, -0.010663, -0.032952, 0.09377, 0.021707, 0.069933, -2681e-6, -0.124426, -0.242395, 0.061315, -0.835642, -0.602618, -0.060753, 0.116808, -0.066518, -0.026166, -0.447148, -0.403302, -0.03748, -0.123678, -0.132715, -0.123015, -0.196733, 0.088088, -0.31713, -0.270003, -0.011764, 0.123212, -2987e-6, -0.385279, -0.01534, -0.162513, 0.162132], [0.13948, -0.324477, -0.064685, 0.236569, 0.077806, 0.385734, -0.431468, 0.047547, -0.09106, 0.106434, 0.336772, -0.018091, 0.078263, 0.275705, 0.094213, -0.03751, 0.490718, 2956e-6, 0.023129, -0.022088, -0.106011, 0.44413, -0.026616, 0.063944, -0.026916, -0.187192, 0.430545, -0.034509, 1409e-6, -0.142046, -0.090944, 0.225035, -0.06017, 0.06987, 0.192387, 0.148927], [0.18601, -0.44868, -0.499536, 0.047468, -0.015454, 0.037197, 0.0426, -0.058311, 0.024301, -0.023137, 0.038345, -0.156918, 0.035417, 0.088412, 0.06166, -0.300673, -3039e-6, 0.256951, -0.557989, -0.050652, 0.080057, 7855e-6, -0.014257, 0.129281, 0.202298, 0.031525, -0.015411, 0.358951, -0.55312, -0.041428, 0.035668, 0.03971, -0.094928, 0.214568, 0.145528, 0.025043], [0.079359, 0.129894, 0.147554, 0.072445, -0.339895, 0.799889, 0.279257, 0.031111, -0.025794, -0.071217, 0.044787, 0.031796, 0.113681, -0.059786, -0.121068, -0.10827, -0.093019, -0.062147, -0.175245, -0.010987, 0.178047, -0.222094, -0.187395, 0.040361, -0.081449, -0.08262, 0.215761, -0.177228, 0.033481, 0.258077, 0.351255, 0.129302, -0.481615, 0.034562, -0.13751, -0.341449], [-0.027807, -0.083713, -0.294529, 0.443978, -0.096969, -0.01437, 0.145833, 0.149763, 0.320681, -0.105539, 0.06641, -0.037409, -0.055297, 0.422439, -0.1234, 0.251296, -0.084782, -1147e-6, -0.113237, -0.584431, -0.05541, 0.123832, 0.104226, 0.070074, 0.014333, -0.422581, 0.187424, 0.317003, 0.340868, -0.185823, -0.110369, -0.168283, -0.349385, -0.214998, 0.386998, -0.843165], [0.036012, -0.06148, 0.467404, 0.331475, -0.429657, -0.064116, -0.03779, 0.058902, 0.232575, -0.023803, -0.013489, 0.045056, 0.494784, 0.189789, -0.703589, 0.089857, -0.126356, -0.062936, -0.555681, -0.237803, 0.601907, -0.031933, -0.033579, 0.018793, -7056e-6, -0.042632, 0.033707, -0.011433, -0.581917, -0.234721, 7802e-6, 0.064945, -0.034099, 0.529231, 0.114651, -1.689911], [0.022777, 0.501078, 0.730993, 0.38753, 0.093191, 0.109614, 0.057747, 0.171286, -0.03801, -0.031313, 0.142379, -0.028072, 0.318179, 0.374805, -0.072147, 0.401815, -0.0692, 204e-5, -0.500776, -0.510937, -0.283105, -0.061471, 0.015454, 0.06762, -0.063129, 0.025348, 0.070988, 0.278995, -0.136776, -0.076487, 0.139312, -0.196176, -0.304529, 0.309235, 0.44087, -0.145791], [-0.092257, 0.180335, -0.193976, -8293e-6, 18e-6, -0.024111, 0.070744, 0.103713, 0.119174, -0.135372, 0.131534, 0.194943, -0.338818, 0.331956, -0.019256, 0.286386, -0.088167, -0.600619, 0.185789, -0.385501, -0.118542, -0.150885, 0.14373, 0.116016, 0.107589, 0.094972, 0.072817, 0.563968, 0.57559, -0.176528, 0.244487, -0.098573, 1.323919, -0.520744, 0.196241, -0.0957], [-0.153043, 0.132521, -0.151681, -0.080517, -0.050971, 0.164931, 0.121945, -0.334483, -0.089449, 0.216361, 0.182534, 0.055667, 0.21523, 0.03367, -0.285224, 0.187051, -0.100576, 0.090455, -0.297099, -0.069193, -0.164713, 0.133171, 0.112488, -0.233828, -0.289799, -0.054265, -0.134963, 0.162716, -0.419181, -0.041283, 0.171538, 0.094982, 0.081088, 0.133873, 0.037055, 0.033144], [-0.573951, -0.383069, -0.198986, -0.053123, 0.066031, 0.149736, -0.103586, 0.012637, -0.106008, 0.061606, 0.274617, -1965e-6, 0.040282, -0.0783, 4764e-6, -0.454277, -0.0938, -0.160457, 0.041756, 0.250044, 0.048646, 0.03502, 0.168419, 0.136513, -0.01944, -0.035757, -0.354129, -0.141362, -0.11144, 0.108914, -0.076895, 0.170675, 0.349856, 0.145785, -0.030825, 0.126477], [0.074393, 0.153916, -0.030702, -0.061457, 0.327309, 0.126228, -0.092422, 0.011333, -0.141947, 0.165011, 0.1522, 0.197388, 0.117788, 0.20224, -0.221006, -0.061269, 3103e-6, -0.271668, -0.079713, 0.172446, 0.868874, -0.014318, -0.056389, -78e-5, -0.044106, 0.069871, -0.094959, -0.196939, 1556e-6, 0.077423, 0.667709, -0.137012, 0.206244, 0.069575, -0.098937, -0.801131], [-0.074022, -0.072556, 0.230739, 0.184197, 0.299779, 0.152731, -0.170764, 0.011133, -0.016926, -0.532361, -0.107221, -0.472491, 0.29041, -0.215284, -0.035109, -0.287165, 0.041846, 0.819225, -0.294807, 0.422508, 0.168621, -0.098386, -0.036079, -0.124976, 0.017144, -0.074872, -0.047799, 0.685866, -0.544817, 0.170277, -0.100101, 0.02072, -0.629622, 0.41873, -0.351297, -0.090893], [-0.197467, -0.360536, -0.268543, -0.281718, -0.178039, -0.080455, 9745e-6, 0.12343, -0.07194, -0.054137, -0.087743, -0.043828, -0.045115, 9068e-6, 0.109857, 0.011063, 4338e-6, -0.099888, -0.2834, -0.212454, -0.139935, -0.039267, -1219e-6, 0.026829, -0.101163, 0.180012, -0.012596, -0.299057, -0.407779, -0.306142, -0.153442, 0.049322, -0.090141, 0.060956, 0.136644, 0.30707], [-0.036416, -0.142495, -0.112244, -0.593803, -1.200998, -0.099064, -0.066492, -0.040916, -0.080086, 0.273817, -0.136563, -0.063934, -0.198195, -0.066225, 0.239523, -0.155947, 0.093545, 0.170183, 0.389623, 0.050643, 0.09473, 7823e-6, -0.113712, -0.051977, -0.036318, -0.097588, 0.179523, 0.233219, 0.400091, -2284e-6, -0.066701, -0.03303, -0.046743, -0.33306, -0.157791, 0.062558], [0.072069, -0.129476, -0.22063, -0.152313, 0.10243, 0.048851, 0.060658, -0.126062, 0.088233, -0.010353, 0.088187, -0.447735, 1.209991, 0.577317, -0.051453, 0.346015, -0.154168, 0.319994, 1.218125, 0.814765, 0.068696, 0.01524, 0.080018, -0.017139, -802e-6, 0.062946, -0.375057, 0.20839, -0.280784, -0.320093, -0.237369, 0.343554, -0.096385, -0.020201, -0.20581, 0.194674]], bias: [-0.895915, 0.561967, -1.051125, 1.250319, 2.010731, -0.345961, 2.089474, 0.693293, -1.396524, 0.292972, -1.061045, -0.220659, -1.189534, -1.603491, -0.855002, -0.325257, 0.526165, 2.615318, -1.759167, -1.022, 0.769686, 1.130571, 1.511752, -481e-6, -1.147261, -0.551134, -0.273143, -0.551881, 0.922116, -0.16004, -1.307762, -2.707901] }, output: { weights: [[1.050347, 0.201758, -1.186596, 0.979285, 1.303747, 0.981369, -1.413523, -1.056396, -0.526264, 0.100274, -0.364737, -0.14452, -0.471564, -0.413803, -0.868274, 0.749997, -0.349333, 0.154061, 1.381245, 0.306942, 1.248829, 0.204936, 1.23273, 0.381077, 0.923746, 0.389057, -1.008433, -0.827569, 0.472737, -1.058191, -0.235837, -0.202106], [-0.417143, -0.397205, -0.327663, 1.109127, -0.339259, -0.217067, -0.425292, -0.298301, -0.613819, 0.852555, -1.517206, 0.952009, -0.198153, -1.134149, -0.853354, -0.948778, -0.448751, 0.519742, -0.038557, -0.294051, -0.27347, -1.516689, -0.543692, -0.784054, -0.843696, -0.454776, 0.435315, -1.322543, 0.987039, -0.227181, -1.203111, -0.510913], [0.855442, 1.155376, -0.119399, 0.742711, 0.117552, 0.67473, 0.720286, -1.071041, -1.088781, 1.313279, -0.553855, -0.335638, 0.348697, 0.40924, 0.505908, 0.040931, 1.016505, -1.387962, -0.107881, -1.16105, -0.014917, 0.740683, 0.775776, 0.531585, 1.371031, 0.025551, -0.326365, -0.189692, -1.373379, 0.107023, -0.880698, -0.764738], [0.560736, 0.718103, 0.194448, 1.012933, 0.692693, 0.641288, 0.179177, -1.424588, 0.710652, -1.382975, -0.841131, -0.820718, -1.428106, 0.813486, -0.368819, -0.797458, 0.198983, -0.251595, 0.020654, 0.317018, 0.1844, -0.010905, 1.776705, 1.208238, -0.621627, 1.05131, -0.073638, -0.482879, 0.914115, 0.31386, -1.128227, 2.275133]], bias: [-3.900835, -5.510718, -3.546081, -3.997499] }, thresholds: [0.875, 0.75, 0.8, 0.85] };

// src/drums/drum-hits.ts
var REFERENCE = { windowMs: 70, guardMs: 25 };
var MIN_LEVEL_OF_LOUDNESS2 = 0.1;
var BAND_COUNT = 5;
var CLASSIFY_AFTER_MS = 2e3 / 60;
var MERGE_MS = 20;
var SAME_HIT_MS = 45;
var BEFORE_FROM_MS = 120;
var BEFORE_TO_MS = 30;
var HISTORY_SLOTS2 = 64;
var RISE_FLOOR_DB = -12;
var POWER_EPS = 1e-4;
var KEEP_MS = 3e3;
var WARMUP_MS2 = 1e3;
var DRUM_SENSITIVITY = 2;
var DRUM_KINDS = ["kick", "hat", "snare", "clap"];
var DRUM_HIT_MODEL = drum_hit_model_default;
var DRUM_CENTER_HZ = { kick: 88, hat: 5e3, snare: 390, clap: 1300 };
var log10 = (value) => Math.log10(value);
var drumFeatures = (trackers, readings, levels, { before, edges, peak }) => {
  const added = before.map((power, b) => Math.max(0, (levels[b] ?? 0) ** 2 - power) + POWER_EPS);
  const bed = before.map((power) => power + POWER_EPS);
  const addedTotal = added.reduce((sum, v) => sum + v, 0);
  const bedTotal = bed.reduce((sum, v) => sum + v, 0);
  const addedAtPeak = before.map((power, b) => Math.max(0, (peak[b] ?? 0) - power) + POWER_EPS);
  const addedAtPeakTotal = addedAtPeak.reduce((sum, v) => sum + v, 0);
  return [
    ...trackers.map(({ recentRiseDb }) => Math.max(RISE_FLOOR_DB, recentRiseDb)),
    ...readings.map(({ level, loudness }) => loudness > 0 ? level / loudness : 0),
    ...added.map((v) => log10(v) - log10(addedTotal)),
    log10(addedTotal) - log10(bedTotal),
    ...added.map((v, b) => log10(v) - log10(bed[b] ?? POWER_EPS)),
    ...edges.map((edge) => edge ? 1 : 0),
    ...addedAtPeak.map((v, b) => log10(v) - log10(bed[b] ?? POWER_EPS)),
    ...addedAtPeak.map((v) => log10(v) - log10(addedAtPeakTotal))
  ];
};
var checkedDrumModels = /* @__PURE__ */ new WeakSet();
var checkDrumModel = (model) => {
  if (checkedDrumModels.has(model)) return;
  const what = "Drum hit model";
  const { features, output, kinds, thresholds } = model;
  checkInputLayout(what, features, DRUM_HIT_MODEL.features, {});
  checkMlpShape(model, what);
  checkLength(what, "output rows", output.weights, kinds.length);
  checkLength(what, "thresholds", thresholds, kinds.length);
  checkedDrumModels.add(model);
};
var drumProbabilities = (features, model = DRUM_HIT_MODEL) => {
  checkDrumModel(model);
  return forward(model, standardize(model, features)).map(sigmoid);
};
var defaultDrumThresholds = (model = DRUM_HIT_MODEL) => {
  const of = (kind) => model.thresholds[model.kinds.indexOf(kind)] ?? 1;
  return { kick: of("kick"), hat: of("hat"), snare: of("snare"), clap: of("clap") };
};
var kindsOf = (probabilities2, model, thresholds) => DRUM_KINDS.filter((kind) => {
  const k = model.kinds.indexOf(kind);
  return k >= 0 && (probabilities2[k] ?? 0) > thresholds[kind];
});
var DrumHits = class {
  constructor(onCandidate, model = DRUM_HIT_MODEL) {
    this.onCandidate = onCandidate;
    this.model = model;
    this.trackers = Array.from({ length: BAND_COUNT }, () => new BandTracker(void 0, REFERENCE, MIN_LEVEL_OF_LOUDNESS2));
    this.hits = DRUM_KINDS.map(() => []);
    this.last = DRUM_KINDS.map(() => null);
    // Recent frames' times and power per band, for the level a hit adds to.
    this.historyT = new Float64Array(HISTORY_SLOTS2);
    this.historyPower = new Float64Array(HISTORY_SLOTS2 * BAND_COUNT);
    this.head = 0;
    this.count = 0;
    this.pending = [];
    this.firstT = null;
    /** How sure the model has to be for each drum (0 to 1): the model's own until setThresholds changes them. */
    this.getThresholds = () => this.thresholds;
    /**
     * Changes how sure the model has to be for the drums given (0 to 1, a value outside clamped to it), from the next candidate called; for
     * tuning by ear. The model is not changed: a candidate's probabilities are the same, only which drums they call.
     */
    this.setThresholds = (thresholds) => {
      const next = { ...this.thresholds };
      DRUM_KINDS.forEach((kind) => {
        const value = thresholds[kind];
        if (value !== void 0 && Number.isFinite(value)) next[kind] = Math.min(1, Math.max(0, value));
      });
      this.thresholds = next;
    };
    this.push = (t, levels, dtMs, sensitivity) => {
      const thresholdDb = thresholdDbFor(sensitivity);
      const steps = this.trackers.map((tracker, b) => tracker.step(levels[b] ?? 0, Math.max(dtMs, 1), thresholdDb, false));
      if (this.firstT === null) this.firstT = t;
      const warm = t - this.firstT >= WARMUP_MS2;
      const edges = steps.map(({ risingEdge }) => warm && risingEdge);
      if (edges.some(Boolean)) {
        const newest = this.pending[this.pending.length - 1];
        if (newest && t - newest.t < MERGE_MS) edges.forEach((edge, b) => {
          if (edge) newest.edges[b] = true;
        });
        else this.pending.push({ t, edges: [...edges], before: this.powerBefore(t), peak: new Array(BAND_COUNT).fill(0) });
      }
      this.pending.forEach(({ peak }) => levels.forEach((level, b) => {
        if (b < BAND_COUNT) peak[b] = Math.max(peak[b] ?? 0, level ** 2);
      }));
      while (this.pending.length > 0 && t - this.pending[0].t >= CLASSIFY_AFTER_MS - 0.5) this.classify(this.pending.shift(), steps, levels);
      this.hits.forEach((times) => {
        while (times.length > 0 && t - times[0] > KEEP_MS) times.shift();
      });
      this.record(t, levels);
    };
    /** Each drum's hits over the last few seconds (ms, oldest first), in DRUM_KINDS order. Not a copy: do not keep it. */
    this.getHits = () => this.hits;
    /** The snare's and the clap's hits, the ones the snare roll is read from (roll-rate.ts). Not a copy: do not keep it. */
    this.getRollHits = () => this.rollHits;
    /** When each drum last hit (the time of the candidate's first edge), or null before the first. */
    this.getLastHits = () => ({
      kick: this.last[0] ?? null,
      hat: this.last[1] ?? null,
      snare: this.last[2] ?? null,
      clap: this.last[3] ?? null
    });
    this.listOf = (kind) => this.hits[DRUM_KINDS.indexOf(kind)];
    this.classify = (candidate, steps, levels) => {
      const features = drumFeatures(this.trackers, steps.map(({ reading }) => reading), levels, candidate);
      const probabilities2 = drumProbabilities(features, this.model);
      const kinds = kindsOf(probabilities2, this.model, this.thresholds);
      kinds.forEach((kind) => {
        const k = DRUM_KINDS.indexOf(kind);
        const last = this.last[k];
        if (last !== null && last !== void 0 && candidate.t - last < SAME_HIT_MS) return;
        this.hits[k].push(candidate.t);
        this.last[k] = candidate.t;
      });
      this.onCandidate?.({ t: candidate.t, features, probabilities: probabilities2, kinds });
    };
    this.record = (t, levels) => {
      this.historyT[this.head] = t;
      for (let b = 0; b < BAND_COUNT; b++) this.historyPower[this.head * BAND_COUNT + b] = (levels[b] ?? 0) ** 2;
      this.head = (this.head + 1) % HISTORY_SLOTS2;
      this.count = Math.min(this.count + 1, HISTORY_SLOTS2);
    };
    // Mean power per band over the frames BEFORE_FROM_MS to BEFORE_TO_MS before `t` (zero before there are any).
    this.powerBefore = (t) => {
      const sums = new Array(BAND_COUNT).fill(0);
      let n = 0;
      for (let i = 0; i < this.count; i++) {
        const slot = (this.head - 1 - i + HISTORY_SLOTS2) % HISTORY_SLOTS2;
        const age = t - (this.historyT[slot] ?? 0);
        if (age > BEFORE_FROM_MS + 0.5) break;
        if (age < BEFORE_TO_MS - 0.5) continue;
        for (let b = 0; b < BAND_COUNT; b++) sums[b] += this.historyPower[slot * BAND_COUNT + b] ?? 0;
        n++;
      }
      return sums.map((sum) => n > 0 ? sum / n : 0);
    };
    checkDrumModel(model);
    this.rollHits = [this.listOf("snare"), this.listOf("clap")];
    this.thresholds = defaultDrumThresholds(model);
  }
};

// src/drums/roll-rate.ts
var SAME_HIT_MS2 = 45;
var WINDOW_BEATS = 4.5;
var MIN_HITS = 3;
var MAX_GAPS = 3;
var HALF_FLOOR = Math.SQRT2;
var QUARTER_FLOOR = Math.SQRT1_2;
var EIGHTH_FLOOR = Math.SQRT1_2 / 2;
var ENTER_BEATS = 0.5;
var LEAVE_BEATS = 1;
var READ_EVERY_MS = 50;
var recentHits = (hitLists, sinceMs) => {
  const times = hitLists.flatMap((list) => list.filter((time) => time >= sinceMs)).sort((a, b) => a - b);
  return times.filter((time, index) => index === 0 || time - (times[index - 1] ?? time) >= SAME_HIT_MS2);
};
var rollLevel = (hitLists, periodMs, nowMs) => {
  if (periodMs === null || periodMs <= 0) return null;
  const hits = recentHits(hitLists, nowMs - periodMs * WINDOW_BEATS);
  const last = hits[hits.length - 1];
  if (hits.length < MIN_HITS || last === void 0 || nowMs - last > periodMs) return null;
  const gaps = hits.slice(-(MAX_GAPS + 1)).map((time, index, recent) => time - (recent[index - 1] ?? time)).slice(1).sort((a, b) => a - b);
  const ratio = (gaps[Math.floor(gaps.length / 2)] ?? periodMs) / periodMs;
  if (ratio > HALF_FLOOR) return null;
  if (ratio > QUARTER_FLOOR) return 4;
  return ratio > EIGHTH_FLOOR ? 8 : 16;
};
var RollReader = class {
  constructor() {
    this.shown = null;
    this.lastSeenMs = Number.NEGATIVE_INFINITY;
    this.candidate = null;
    this.candidateSinceMs = 0;
    this.candidateLastMs = 0;
    this.lastReadMs = Number.NEGATIVE_INFINITY;
    /** The held note value. The raw reading drops out for a frame now and then, so a short gap neither resets a value on its way in nor clears the shown one. */
    this.read = (hitLists, periodMs, nowMs) => {
      if (periodMs === null || periodMs <= 0) return this.reset();
      const level = rollLevel(hitLists, periodMs, nowMs);
      const enterMs = periodMs * ENTER_BEATS;
      if (level !== null) {
        if (level === this.shown) {
          this.lastSeenMs = nowMs;
          this.candidate = null;
          return this.shown;
        }
        if (level !== this.candidate || nowMs - this.candidateLastMs > enterMs) {
          this.candidate = level;
          this.candidateSinceMs = nowMs;
        }
        this.candidateLastMs = nowMs;
        if (nowMs - this.candidateSinceMs >= enterMs) {
          this.shown = level;
          this.lastSeenMs = nowMs;
          this.candidate = null;
          return this.shown;
        }
      }
      if (this.shown !== null && nowMs - this.lastSeenMs > periodMs * LEAVE_BEATS) this.shown = null;
      return this.shown;
    };
    /**
     * `read`, at most every READ_EVERY_MS; between reads the held value. Safe to call every frame: the hits are only fetched when a read is due.
     */
    this.tick = (hits, periodMs, nowMs) => {
      if (nowMs - this.lastReadMs < READ_EVERY_MS) return this.shown;
      this.lastReadMs = nowMs;
      return this.read(hits(), periodMs, nowMs);
    };
    /** What `read` last returned, for showing it without reading again. */
    this.current = () => this.shown;
    this.reset = () => {
      this.shown = null;
      this.lastSeenMs = Number.NEGATIVE_INFINITY;
      this.candidate = null;
      this.lastReadMs = Number.NEGATIVE_INFINITY;
      return null;
    };
  }
};

// src/risers/riser-model.json
var riser_model_default = { features: ["2s_slope_mid", "2s_slope_hi", "2s_slope_air", "2s_r2_highs", "4s_slope_mid", "4s_slope_hi", "4s_slope_air", "4s_r2_highs", "8s_slope_mid", "8s_slope_hi", "8s_slope_air", "8s_r2_highs", "hi_vs_peak", "air_vs_peak", "2s_robust_slope_highs", "2s_robust_slope_mid", "4s_robust_slope_highs", "4s_robust_slope_mid", "8s_robust_slope_highs", "8s_robust_slope_mid", "4s_rise_share_highs", "8s_rise_share_highs", "hi_vs_min", "air_vs_min", "highs_vs_mean", "mid_vs_peak", "16s_slope_mid", "16s_slope_highs", "32s_slope_mid", "32s_slope_highs", "highs_vs_peak_32s"], mean: [0.70038, 0.971343, 1.250356, 0.166478, 1.235172, 1.766356, 2.353028, 0.205205, 1.768226, 2.666516, 3.692337, 0.253646, -9.257386, -11.311511, 0.92243, 0.474962, 1.846217, 0.920633, 2.555468, 1.246778, 0.510272, 0.547842, 21.521486, 23.27213, 3.310711, -8.328582, 1.592058, 3.348167, 1.599584, 3.367602, -4.649383], scale: [6.127924, 7.011155, 9.031809, 0.247199, 5.15185, 5.723962, 7.18378, 0.267318, 5.022376, 5.360785, 6.567958, 0.274174, 10.982913, 14.174117, 7.605452, 6.314308, 6.260017, 5.428695, 5.895185, 5.311253, 0.232781, 0.287586, 19.723506, 21.452074, 12.760456, 9.622834, 4.572962, 6.459949, 4.567629, 6.444585, 8.746237], hidden: { weights: [[0.105563, 0.073345, -0.157915, 0.021373, -0.227053, -0.268731, -0.270684, -0.161335, -0.179492, -0.218346, -0.313829, -0.022594, -0.132678, -0.084834, -0.016446, 0.097582, -0.0512, -0.165238, 0.046473, -0.083256, 0.130283, -0.086602, -0.12267, -0.069788, -0.202665, -0.141017, -0.211341, -0.095285, -0.173893, -5029e-6, 0.081021], [0.304029, 0.195821, 0.170016, -0.119338, 0.13805, -0.103514, -0.109021, 0.117735, -0.067908, -0.269114, -0.546987, -0.216139, -0.213094, -0.045234, 0.337798, 0.370011, -745e-6, 0.070159, 0.086641, 0.136057, 0.047631, -0.033081, -0.113096, 0.059908, 0.625815, -0.290684, 0.010293, -0.023503, 0.116301, 0.193278, 0.335589], [0.052616, -0.076878, 0.013372, 0.027728, 0.010929, 0.208732, 0.013568, 0.106487, -0.02674, 0.10919, -0.427215, -0.248512, -0.132984, -0.091249, -0.019932, 0.116179, -0.045926, 0.05622, -0.03084, 0.05711, -0.138364, -0.162174, 0.117216, -0.282628, 0.316781, -0.300549, 0.240542, -0.380564, 0.151265, -0.544951, -0.240348], [-0.105418, 55e-6, 0.137401, -0.303266, -0.082488, 7423e-6, 0.049546, -0.153555, 0.05408, 0.037832, 0.06743, -0.277183, 0.157436, 0.112469, 0.082322, -1145e-6, -0.059142, 0.043869, -0.185899, 0.03496, 0.246332, 0.133903, -0.299711, -0.308467, -0.159052, 0.158171, 0.114385, 0.109306, 0.079482, 0.026382, -0.098252], [0.120131, -0.067185, -0.152867, 0.350531, 0.282973, -8968e-6, -0.394813, 0.40335, -0.016612, -0.339078, -0.910053, 0.417734, 0.082723, -0.432433, -0.112236, 0.055526, 0.087455, 0.308607, 0.150103, 0.313481, 0.04128, 0.034086, 0.139918, 0.049744, -0.332489, 0.175246, 0.067997, 0.099592, 0.160504, 0.289086, -0.122822], [-0.073235, 0.053684, -0.032276, -0.010705, -0.026278, 0.222216, 0.196906, 0.21482, -0.087712, 0.108907, 0.082768, 0.044547, -0.03819, -0.267015, 0.044399, 0.015476, 0.074799, 0.021154, 0.11054, -4976e-6, -0.187189, -0.069494, -3299e-6, -0.248144, -0.450696, -0.164796, 0.093257, 0.20819, 0.057928, 0.136644, -0.157467], [0.01696, -0.028143, -0.049488, -0.020521, -0.212187, 0.064163, 0.108272, 0.017836, -0.103625, 0.184205, 0.437179, -0.153557, -0.191329, -0.206771, -0.045174, 0.075906, -0.208465, -0.21355, -0.208463, -0.274304, -0.341476, -0.482788, 0.225228, 0.016037, 0.198583, -0.335433, -0.241707, -0.298802, -0.350676, -0.508722, -0.357165], [0.349769, 0.080048, -0.072001, 0.047232, 0.301319, 0.063268, -0.015894, 0.127756, -0.02047, -0.240936, -0.409546, 0.023584, -0.074091, 0.050739, 0.021957, 0.287258, 0.159314, 0.21548, -0.086988, -0.045884, 0.051581, -0.408975, -0.241196, -0.111877, 0.045209, 0.064495, -0.216949, -0.258991, -0.167277, -0.143983, 0.106923], [0.264946, 0.147587, 0.139817, 0.311982, 0.447513, 0.203483, 0.144311, 0.60614, 0.105707, -741e-6, 2522e-6, -0.022798, 0.119304, -0.240016, 0.140018, 0.205512, 0.143307, 0.326974, 0.35578, 0.255421, 0.026545, 0.075516, -0.254113, -0.144957, 0.054378, 0.183289, -0.013959, 0.328922, 0.053522, 0.462351, 0.023492], [-7223e-6, 2117e-6, 0.016253, -0.024227, -0.024903, 0.041646, 0.032426, 0.010287, -4173e-6, 0.045738, 0.067838, -0.072663, -6438e-6, -0.037938, 0.018399, 0.040232, -0.01167, 0.021588, -9689e-6, -3539e-6, -0.068077, -0.027565, -0.027687, -0.097162, -0.027021, -88e-4, 0.03148, 2333e-6, 8024e-6, -0.047201, -0.086987], [0.151545, 0.068705, -0.033039, -0.386769, 0.179662, -0.036688, -0.154941, -0.173347, 0.05313, 0.151568, 0.23039, -0.068689, 0.056129, -0.306435, 0.01986, 0.170731, -0.142236, 0.276689, -0.048753, 0.122847, -0.111446, -0.086699, -0.122125, 0.079613, -0.121245, 0.37665, 0.057105, 0.047872, 0.031166, -0.025385, -0.286464], [0.273138, 0.099469, 0.170639, 0.08066, 0.098466, 0.09484, 474e-6, 141e-5, 0.159654, 0.216902, 0.282619, -0.066939, 0.131048, 3754e-6, 0.103285, 0.285915, -0.084653, 0.140243, -0.010929, 0.062431, -0.098163, 0.318024, 0.122603, -0.109079, 0.04397, 0.114279, 0.133174, 0.084579, 0.098496, 9715e-6, -0.025125], [0.030467, -0.034255, -193e-6, 0.01364, -0.032649, -0.227669, -0.225621, -0.281648, 0.057209, -0.115823, -0.07622, -0.048942, 0.058049, 0.21118, -0.088313, -0.095348, -0.080037, -0.067414, -0.151546, -0.047671, 0.140107, 0.233135, 0.094075, 0.284181, 0.392395, 0.17815, -0.057474, -0.118267, -0.014137, -0.033108, 0.151366], [-0.020718, 5969e-6, -0.200106, 0.013613, -0.010013, 0.202965, 0.217726, -0.192718, 0.112015, 0.352134, 0.89683, -0.041199, 0.064974, 0.174093, -0.015952, 0.119664, 0.105122, 0.084078, 0.172089, -0.022623, 0.285742, 0.223035, -0.156537, -0.128862, -0.7828, -5619e-6, -0.092775, -0.030991, -0.213116, -0.284846, 0.028667], [0.087524, -0.089924, 0.074401, -0.062656, -0.015966, 0.152614, 0.176314, 0.018417, -0.193675, -5217e-6, -0.429831, 0.074077, 0.056133, 0.280373, 2749e-6, 0.128567, -0.013603, -0.023311, -0.029958, -0.056107, 0.023977, -0.251808, -0.053675, 0.039443, -0.024139, -0.026159, -0.506429, -1.148464, -0.735062, -1.591275, -0.309494], [0.035142, -0.02167, 0.066577, 0.042455, 0.098618, 0.012695, -0.061059, 0.07988, -0.137109, -0.213628, -0.732394, 0.11605, -0.193408, -0.016311, 0.011521, -0.040028, 0.04155, -6706e-6, -0.177079, 0.037219, -0.171018, -0.744468, 0.158319, 0.23405, 0.174099, -0.226999, -0.035733, -0.192023, 0.016282, -0.063697, 0.118226]], bias: [0.557098, 0.439933, -0.388539, 0.804527, 0.605058, -0.528756, 0.465953, 0.42013, 1.320787, 0.146774, 1.808654, -0.91556, 0.449371, -0.469277, -1.770092, 1.320415] }, output: { weights: [[0.821678, 1.198363, -1.091159, -0.824623, 1.489263, -0.859904, -1.284151, 0.903379, 1.258483, -0.23111, -1.053999, -0.75606, 0.867057, -1.400062, -2.290805, 1.201447]], bias: [-6.124361] } };

// src/risers/riser.ts
var BAND_COUNT2 = 5;
var SLOT_MS2 = 100;
var HISTORY_SLOTS3 = 320;
var WINDOWS = [20, 40, 80];
var SHORT_SLOTS = 80;
var LONG_WINDOWS = [16, 32];
var BASS_GONE_DB2 = 6;
var MIN_SLOTS = 10;
var POWER_EPS2 = 1e-6;
var RISE_MS = 400;
var FALL_MS = 150;
var GAP_DB = 25;
var GAP_SLOTS = 5;
var RISER_MODEL = riser_model_default;
var toDb6 = (power) => 10 * Math.log10(power + POWER_EPS2);
var centroidOf = (dbs) => {
  const powers = dbs.map((d) => 10 ** (d / 10));
  const total = powers.reduce((sum, p) => sum + p, 0);
  return total > 0 ? powers.reduce((sum, p, b) => sum + p * b, 0) / total : 0;
};
var highs = (dbs) => ((dbs[3] ?? 0) + (dbs[4] ?? 0)) / 2;
var tiltOf = (dbs) => highs(dbs) - ((dbs[0] ?? 0) + (dbs[1] ?? 0)) / 2;
var robustSlope = (values) => {
  const slopes = [];
  for (let i = 0; i < values.length; i++) for (let j = i + 1; j < values.length; j++) slopes.push(((values[j] ?? 0) - (values[i] ?? 0)) / (j - i));
  if (slopes.length === 0) return 0;
  slopes.sort((a, b) => a - b);
  const mid = Math.floor(slopes.length / 2);
  return slopes.length % 2 ? slopes[mid] : (slopes[mid - 1] + slopes[mid]) / 2;
};
var meansOf = (values, size) => {
  const means = [];
  for (let at = values.length % size; at + size <= values.length; at += size) means.push(values.slice(at, at + size).reduce((sum, v) => sum + v, 0) / size);
  return means;
};
var riseShare = (values, size) => {
  const means = meansOf(values, size);
  if (means.length < 2) return 0;
  return means.slice(1).filter((v, i) => v > means[i]).length / (means.length - 1);
};
var WINDOW_ITEMS = ["slope_bass", "slope_lo", "slope_mid", "slope_hi", "slope_air", "slope_centroid", "slope_tilt", "r2_highs"];
var EXTRA_WINDOW_ITEMS = ["robust_slope_highs", "robust_slope_mid"];
var LONG_ITEMS = ["slope_bass", "slope_mid", "slope_highs", "slope_total"];
var RISER_FEATURE_NAMES = [
  ...WINDOWS.flatMap((size) => WINDOW_ITEMS.map((item) => `${size / 10}s_${item}`)),
  "hi_vs_peak",
  "air_vs_peak",
  "total_vs_peak",
  "centroid",
  ...WINDOWS.flatMap((size) => EXTRA_WINDOW_ITEMS.map((item) => `${size / 10}s_${item}`)),
  "4s_rise_share_highs",
  "8s_rise_share_highs",
  "hi_vs_min",
  "air_vs_min",
  "highs_vs_mean",
  "mid_vs_peak",
  ...LONG_WINDOWS.flatMap((seconds) => LONG_ITEMS.map((item) => `${seconds}s_${item}`)),
  "bass_vs_peak_32s",
  "highs_vs_peak_32s",
  "total_vs_peak_32s",
  "bass_gone_s"
];
var riserFeatures = (history) => {
  const perSecond = 1e3 / SLOT_MS2;
  const now = history[history.length - 1];
  if (!now || history.length < MIN_SLOTS) return new Array(RISER_FEATURE_NAMES.length).fill(0);
  const slots = history.slice(-SHORT_SLOTS);
  const band = (b) => (dbs) => dbs[b] ?? 0;
  const trends = WINDOWS.flatMap((size) => {
    const recent = slots.slice(-size);
    const bandSlopes = Array.from({ length: BAND_COUNT2 }, (_, b) => fit(recent.map(band(b))).slope * perSecond);
    return [
      ...bandSlopes,
      fit(recent.map(centroidOf)).slope * perSecond,
      fit(recent.map(tiltOf)).slope * perSecond,
      fit(recent.map(highs)).r2
    ];
  });
  const robust = WINDOWS.flatMap((size) => {
    const recent = slots.slice(-size);
    const half = perSecond / 2;
    return [robustSlope(meansOf(recent.map(highs), half)) * 2, robustSlope(meansOf(recent.map(band(2)), half)) * 2];
  });
  const total = (dbs) => toDb6(dbs.reduce((sum, d) => sum + 10 ** (d / 10), 0));
  const long = longContext(history, total);
  const peak = (value) => Math.max(...slots.map(value));
  const low = (value) => Math.min(...slots.map(value));
  const [hi, air, mid] = [band(3), band(4), band(2)];
  const highsNow = highs(now);
  const highsMean = slots.reduce((sum, dbs) => sum + highs(dbs), 0) / slots.length;
  return [
    ...trends,
    hi(now) - peak(hi),
    air(now) - peak(air),
    total(now) - peak(total),
    centroidOf(now),
    ...robust,
    riseShare(slots.slice(-40).map(highs), 5),
    riseShare(slots.map(highs), 10),
    hi(now) - low(hi),
    air(now) - low(air),
    highsNow - highsMean,
    mid(now) - peak(mid),
    ...long
  ];
};
var longContext = (history, total) => {
  const perSecond = 1e3 / SLOT_MS2;
  const secondMeans = (value) => meansOf(history.map(value), perSecond);
  const bass = secondMeans((dbs) => dbs[0] ?? 0);
  const highsSeries = secondMeans(highs);
  const totalSeries = secondMeans(total);
  const series = [bass, secondMeans((dbs) => dbs[2] ?? 0), highsSeries, totalSeries];
  if (bass.length < 2) return new Array(LONG_WINDOWS.length * LONG_ITEMS.length + 4).fill(0);
  const slopes = LONG_WINDOWS.flatMap((seconds) => series.map((values) => fit(values.slice(-seconds)).slope));
  const last = (values) => values[values.length - 1] ?? 0;
  const vsPeak = (values) => last(values) - Math.max(...values);
  const bassPeak = Math.max(...bass);
  const lastLoud = bass.reduce((at, v, i) => v > bassPeak - BASS_GONE_DB2 ? i : at, 0);
  return [...slopes, vsPeak(bass), vsPeak(highsSeries), vsPeak(totalSeries), bass.length - 1 - lastLoud];
};
var riserInputs = (model) => {
  checkMlpShape(model, "riser-model.json");
  return inputIndexes(model, RISER_FEATURE_NAMES, "riser-model.json");
};
var riserProbability = (features, model = RISER_MODEL) => scoreProbability(model, riserInputs(model), features);
var nextSlotStart = (start, t, slotMs) => {
  const next = start + slotMs;
  return t - next >= slotMs ? t : next;
};
var RiserDetector = class {
  constructor(onSlot, model = RISER_MODEL) {
    this.onSlot = onSlot;
    this.model = model;
    this.sums = new Float64Array(BAND_COUNT2);
    this.frames = 0;
    this.slotStart = null;
    this.slots = [];
    this.score = 0;
    this.lastT = null;
    this.quietSlots = 0;
    this.push = (t, levels) => {
      if (this.slotStart === null) this.slotStart = t;
      for (let b = 0; b < BAND_COUNT2; b++) this.sums[b] += (levels[b] ?? 0) ** 2;
      this.frames++;
      if (t - this.slotStart >= SLOT_MS2 - 0.5) this.closeSlot(t);
    };
    /** The smoothed score, 0 to 1. */
    this.getScore = () => this.score;
    this.reset = () => {
      this.sums.fill(0);
      this.frames = 0;
      this.slotStart = null;
      this.slots.length = 0;
      this.score = 0;
      this.lastT = null;
      this.quietSlots = 0;
    };
    // After a gap, every slot before it reads as the gap now: the next sound rises out of silence, the way the training clips' risers did.
    this.forgetBeforeGap = () => {
      const level = this.slots[this.slots.length - 1] ?? [];
      for (let i = 0; i < this.slots.length - 1; i++) this.slots[i] = [...level];
    };
    this.closeSlot = (t) => {
      this.slots.push(Array.from(this.sums, (sum) => toDb6(sum / Math.max(1, this.frames))));
      if (this.slots.length > HISTORY_SLOTS3) this.slots.shift();
      const mix = (dbs) => toDb6(dbs.reduce((sum, d) => sum + 10 ** (d / 10), 0));
      const recent = this.slots.slice(-SHORT_SLOTS);
      const quiet = Math.max(...recent.map(mix)) - mix(recent[recent.length - 1] ?? []) >= GAP_DB;
      this.quietSlots = quiet ? this.quietSlots + 1 : 0;
      if (this.quietSlots === GAP_SLOTS) this.forgetBeforeGap();
      this.sums.fill(0);
      this.frames = 0;
      this.slotStart = nextSlotStart(this.slotStart ?? t, t, SLOT_MS2);
      const features = riserFeatures(this.slots);
      const probability = this.slots.length >= MIN_SLOTS ? scoreProbability(this.model, this.inputs, features) : 0;
      const dt = this.lastT === null ? SLOT_MS2 : t - this.lastT;
      this.lastT = t;
      this.score += (probability - this.score) * (1 - Math.exp(-dt / (probability >= this.score ? RISE_MS : FALL_MS)));
      this.onSlot?.({ t, features, probability });
    };
    this.inputs = riserInputs(model);
  }
};

// src/risers/tick-extras.ts
var BANDS6 = ONSET_BANDS.length;
var SPECTRUM_BANDS = 40;
var SPECTRUM_LOW_HZ = 40;
var SPECTRUM_HIGH_HZ = 16e3;
var spectrumEdgesHz = () => {
  const ratio = SPECTRUM_HIGH_HZ / SPECTRUM_LOW_HZ;
  return Array.from({ length: SPECTRUM_BANDS + 1 }, (_, i) => Math.round(SPECTRUM_LOW_HZ * ratio ** (i / SPECTRUM_BANDS) * 10) / 10);
};

// src/risers/spectrum-reducer.ts
var SpectrumReducer = class {
  constructor(sampleRate, binCount) {
    this.out = new Uint8Array(SPECTRUM_BANDS);
    /** The pooled bands. Not a copy: read it before the next call. */
    this.reduce = (bins) => {
      for (let b = 0; b < SPECTRUM_BANDS; b++) {
        let sum = 0;
        const from = this.from[b];
        const to = this.to[b];
        for (let i = from; i < to; i++) sum += bins[i] ?? 0;
        this.out[b] = Math.round(sum / (to - from));
      }
      return this.out;
    };
    const binHz = sampleRate / 2 / binCount;
    const edges = spectrumEdgesHz();
    this.from = new Int32Array(SPECTRUM_BANDS);
    this.to = new Int32Array(SPECTRUM_BANDS);
    for (let b = 0; b < SPECTRUM_BANDS; b++) {
      const lo = Math.ceil(edges[b] / binHz);
      const hi = Math.min(binCount, Math.ceil(edges[b + 1] / binHz));
      if (hi > lo) {
        this.from[b] = lo;
        this.to[b] = hi;
      } else {
        const nearest = Math.min(binCount - 1, Math.round(Math.sqrt(edges[b] * edges[b + 1]) / binHz));
        this.from[b] = nearest;
        this.to[b] = nearest + 1;
      }
    }
  }
};

// src/risers/sweep-model.json
var sweep_model_default = { features: ["2s_ridge_slope", "2s_ridge_r2", "2s_shift_up", "2s_region0_slope", "2s_region1_slope", "2s_region2_slope", "2s_region3_slope", "2s_rising_share", "4s_ridge_slope", "4s_ridge_r2", "4s_shift_up", "4s_region0_slope", "4s_region1_slope", "4s_region2_slope", "4s_region3_slope", "4s_rising_share", "8s_ridge_slope", "8s_ridge_r2", "8s_shift_up", "8s_region0_slope", "8s_region1_slope", "8s_region2_slope", "8s_region3_slope", "8s_rising_share", "ridge_now", "standout_now", "region0_vs_peak", "region1_vs_peak", "region2_vs_peak", "region3_vs_peak"], mean: [0.443913, 0.395315, 6536e-6, 0.35483, 0.454211, 0.728023, 0.656861, 0.476571, 1.062994, 0.329921, 749e-5, 0.795568, 1.016873, 1.660538, 1.535736, 0.53409, 1.680419, 0.344347, 5788e-6, 1.199435, 1.581291, 2.670403, 2.522784, 0.635719, 11.42579, 8.008911, -4.059812, -4.220733, -5.927583, -6.189794], scale: [5.259703, 0.331269, 0.167349, 4.65535, 4.90238, 7.038054, 7.098454, 0.347485, 3.555271, 0.301892, 0.139392, 3.357103, 3.687691, 5.485984, 5.453, 0.368615, 2.970928, 0.302209, 0.11597, 3.101633, 3.302736, 4.765075, 4.69201, 0.376496, 7.567212, 7.710673, 5.899882, 6.558449, 9.731041, 10.433154], hidden: { weights: [[-1283e-6, 2726e-6, -1092e-6, 1314e-6, 1848e-6, 966e-6, 1397e-6, 816e-6, 1425e-6, 273e-6, -331e-6, -677e-6, 372e-6, -308e-6, 446e-6, -659e-6, 623e-6, 71e-6, -268e-6, -1202e-6, -75e-5, 1264e-6, 1399e-6, 2013e-6, 244e-5, 2319e-6, -171e-5, 345e-6, 824e-6, 3439e-6], [-0.013034, 0.02555, 0.056868, 0.049554, 0.132106, -0.043788, 0.243728, 0.401822, -0.335634, 0.151457, 0.111796, 0.25978, -0.075126, -0.220037, -0.059909, -0.082779, -0.502026, 0.057795, -0.218924, 0.147534, -0.270089, -0.296279, -0.150314, -0.164351, 0.097162, 0.379933, -0.078218, 0.080602, 0.054135, 0.435575], [-0.512978, -0.06476, -0.22517, -0.115348, -0.017801, -0.174015, -0.716291, -0.157789, -0.279519, -0.020995, -0.065898, -0.19286, 0.073151, 0.171952, -0.026314, -0.294618, 0.251696, -0.119056, -0.038036, -0.09868, 0.211323, 0.296524, 0.253102, 0.055671, -0.123839, -0.384636, 0.06608, -0.137274, -0.167633, -0.339345], [-0.498962, 0.111012, -0.027911, -0.09596, -0.297458, -0.181533, -0.488848, -0.612657, -0.01567, 0.098381, 0.015455, 0.017168, 0.210428, 0.167908, -0.097678, 0.155255, -0.215844, 0.086658, -0.069193, -0.244838, -0.14769, -0.027688, -0.107327, 0.102909, -0.12947, 0.214123, -0.142286, -0.052713, -0.18656, -0.190265], [-0.024294, 0.011494, 0.202988, -0.068989, 0.019392, 0.130263, 0.154981, -0.133527, -0.367998, -0.024582, -0.252614, -0.113477, 0.043755, 0.044039, -0.136218, -0.214217, -0.501393, -0.122412, -0.142907, -0.142183, -0.178689, -0.65561, -0.461841, -0.185309, 0.19832, 0.226674, 0.109957, 0.014203, 0.178246, 0.027865], [0.088901, -0.146901, -0.156788, -0.113097, 0.03116, 0.104746, 0.02287, 0.088075, 0.036196, -0.048503, -0.176134, -0.016307, 0.079926, 0.15615, 0.085399, 0.198666, -0.048465, 0.154192, -0.088434, -0.065299, -0.049797, -0.093012, -0.111315, 0.170781, -0.040959, -0.206615, 0.130199, 0.271821, 0.1427, -0.036551], [0.086238, -3888e-6, 0.418286, -0.015526, -0.160894, 195e-5, 0.1731, 0.08574, 0.140288, -0.19398, -2222e-6, -0.080256, 0.067413, 0.181176, 0.011438, 0.010535, 0.725668, -0.340437, -0.152079, 0.070177, 0.590018, 0.432086, 0.365857, 0.057038, -0.102997, -1.225864, 0.035582, -0.088239, 0.438593, 0.263923], [0.236357, 0.065541, 0.767151, 0.038986, -9521e-6, -0.104245, 0.281906, -0.074764, 0.076533, 1483e-6, -0.057667, 0.067853, 0.056601, -0.08482, 0.114689, 0.175433, -0.289907, -0.096107, -0.258865, -0.120681, -0.230958, -0.236006, -0.182406, 0.192185, 0.27657, 0.076044, -0.086627, 3433e-6, -0.038704, 0.219024], [0.079027, 0.129096, 0.05577, -5933e-6, -0.079949, 0.238334, -0.150036, 0.453184, 2403e-6, 0.177174, -0.12597, -0.081243, 796e-6, 0.255716, -0.23863, 0.208724, 0.080223, 0.182357, -0.164637, 0.037584, 0.433837, 0.765467, 0.187733, 0.232216, -0.194681, -0.177129, -0.040116, 0.334761, -0.114817, -0.321474], [-0.10246, 0.109852, 0.247326, 0.016224, 0.207518, 0.270721, 0.232051, 0.070307, -0.326504, -0.292229, -0.310132, -0.022962, -0.194153, -3747e-6, -0.274228, -0.626614, -0.434091, -0.088984, 0.170903, -0.135421, -0.115703, -0.074814, -0.054421, -0.05538, 0.233087, 0.13092, 0.012903, 0.190347, 0.320538, 0.340704], [0.017898, -0.065123, -0.070427, 0.259127, -0.282188, 0.017308, 0.318835, 0.127727, 0.112955, -0.040701, -0.122096, 0.396572, -0.466029, -0.099716, 0.147276, -0.018547, 0.369005, 0.258813, 0.051709, 0.126197, -0.172207, -0.322857, -0.278248, -0.64247, 0.349605, -0.185107, -0.254157, -0.681139, -0.084318, 0.341309], [-843e-6, 1916e-6, -1029e-6, 873e-6, 1403e-6, 821e-6, 1074e-6, 766e-6, 1062e-6, 79e-6, -396e-6, -486e-6, 383e-6, -119e-6, 426e-6, -314e-6, 348e-6, 0, -257e-6, -943e-6, -596e-6, 804e-6, 911e-6, 148e-5, 1709e-6, 161e-5, -1145e-6, 404e-6, 685e-6, 248e-5], [-425e-6, 93e-5, -457e-6, 435e-6, 654e-6, 351e-6, 503e-6, 308e-6, 522e-6, 98e-6, -185e-6, -265e-6, 151e-6, -9e-5, 176e-6, -199e-6, 231e-6, 49e-6, -162e-6, -44e-5, -263e-6, 42e-5, 487e-6, 729e-6, 844e-6, 821e-6, -595e-6, 154e-6, 327e-6, 1215e-6], [-0.065942, 0.112412, -758e-6, 0.014783, -0.126936, -0.135983, 0.118228, 0.028685, -0.058433, 0.113697, 0.065092, -0.231677, 0.023209, 0.104763, 0.372676, 0.239747, -0.591462, -0.081908, 0.035336, 0.075134, 0.090473, -1.074441, -0.926534, -0.18254, -0.011917, 0.3173, -0.033274, 0.199671, -0.063731, -0.764038], [0.195009, 0.106501, -0.073502, 0.082861, 0.434639, 0.088862, -0.156005, -9612e-6, -0.234724, 0.031078, 0.032539, 0.06402, 0.188846, -0.144522, -0.162672, -0.175825, 0.30856, -0.481269, -0.027674, 0.095532, -0.035763, 0.172585, 0.165883, 0.101879, -0.037179, -0.134019, 0.06831, -0.129241, -0.645783, -0.724015], [0.10805, -0.014547, -0.1386, 0.129531, 0.203026, 0.095545, 0.154664, -0.058086, 0.071365, -0.268869, -0.407712, 0.087937, 0.230531, 0.091394, 0.274321, -0.021373, 0.159308, 0.077538, -0.316444, 0.144842, 0.120089, -0.09846, 0.07902, 0.020924, 0.101748, 0.365986, -0.143723, -0.059085, -0.12117, -0.025812]], bias: [-0.020864, 0.243247, 0.485701, 1.081907, -1.308922, 0.837869, -0.603954, -0.104963, 0.067434, 0.582368, 1.177114, -0.203215, 0.078251, -0.647524, 1.463763, 0.502994] }, output: { weights: [[7753e-6, 1.127834, -1.235868, 1.047527, -1.300652, -0.599951, -1.889817, 1.028967, 1.323969, 1.29151, -1.531513, 5847e-6, 2664e-6, -1.862225, -1.317514, -0.824239]], bias: [-2.990698] } };

// src/risers/sweep.ts
var TICK_MS3 = 50;
var TICKS_PER_STEP = 10;
var HISTORY_STEPS = 16;
var WINDOWS2 = [4, 8, 16];
var MIN_STEPS = 4;
var TICKS_PER_SLOT2 = 2;
var SWEEP_FROM_HZ = 300;
var REGIONS_HZ = [[300, 1e3], [1e3, 3e3], [3e3, 8e3], [8e3, 16e3]];
var SHIFTS = [1, 2];
var RISE_MS2 = 400;
var FALL_MS2 = 150;
var GAP_DB2 = 25;
var GAP_SLOTS2 = 5;
var DB_PER_BYTE = 70 / 255;
var SWEEP_MODEL = sweep_model_default;
var EDGES = spectrumEdgesHz();
var centreHz = (b) => Math.sqrt((EDGES[b] ?? 1) * (EDGES[b + 1] ?? 1));
var SWEEP_BANDS = Array.from({ length: SPECTRUM_BANDS }, (_, b) => b).filter((b) => centreHz(b) >= SWEEP_FROM_HZ);
var REGION_BANDS = REGIONS_HZ.map(([lo, hi]) => SWEEP_BANDS.filter((b) => centreHz(b) >= lo && centreHz(b) < hi));
var PER_WINDOW = ["ridge_slope", "ridge_r2", "shift_up", ...REGIONS_HZ.map((_, r) => `region${r}_slope`), "rising_share"];
var SWEEP_FEATURE_NAMES = [
  ...WINDOWS2.flatMap((steps) => PER_WINDOW.map((item) => `${steps / 2}s_${item}`)),
  "ridge_now",
  "standout_now",
  ...REGIONS_HZ.map((_, r) => `region${r}_vs_peak`)
];
var mean = (values) => values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : 0;
var ridgeOf = (residual) => {
  let weight = 0;
  let sum = 0;
  let standout = 0;
  residual.forEach((r, i) => {
    if (r <= 0) return;
    weight += r * r;
    sum += r * r * i;
    standout = Math.max(standout, r);
  });
  return { at: weight > 0 ? sum / weight : 0, standout };
};
var shiftUp = (before, now) => {
  const corr = (shift) => {
    let sum = 0;
    for (let i = Math.max(0, shift); i < now.length && i - shift < before.length; i++) sum += (now[i] ?? 0) * (before[i - shift] ?? 0);
    return sum;
  };
  const level = corr(0);
  const norm = Math.sqrt(now.reduce((s, v) => s + v * v, 0) * before.reduce((s, v) => s + v * v, 0));
  if (norm <= 0) return 0;
  return SHIFTS.reduce((s, k) => s + corr(k) - corr(-k), 0) / Math.max(norm, Math.abs(level));
};
var sweepFeatures = (steps) => {
  const now = steps[steps.length - 1];
  if (!now || steps.length < MIN_STEPS) return new Array(SWEEP_FEATURE_NAMES.length).fill(0);
  const perSecond = 1e3 / (TICK_MS3 * TICKS_PER_STEP);
  const baseline = SWEEP_BANDS.map((b) => mean(steps.map((s) => s[b] ?? 0)));
  const residuals = steps.map((s) => SWEEP_BANDS.map((b, i) => (s[b] ?? 0) - (baseline[i] ?? 0)));
  const ridges = residuals.map(ridgeOf);
  const region = (s, r) => mean((REGION_BANDS[r] ?? []).map((b) => s[b] ?? 0));
  const trends = WINDOWS2.flatMap((size) => {
    const recent = steps.slice(-size);
    const recentResiduals = residuals.slice(-size);
    const line = fit(ridges.slice(-size).map(({ at }) => at));
    const shifts = recentResiduals.slice(1).map((r, i) => shiftUp(recentResiduals[i] ?? [], r));
    const regionSlopes = REGIONS_HZ.map((_, r) => fit(recent.map((s) => region(s, r))).slope * perSecond);
    const rising = SWEEP_BANDS.filter((b) => fit(recent.map((s) => s[b] ?? 0)).slope > 0).length / SWEEP_BANDS.length;
    return [line.slope * perSecond, line.r2, mean(shifts), ...regionSlopes, rising];
  });
  const last = ridges[ridges.length - 1] ?? { at: 0, standout: 0 };
  const vsPeak = REGIONS_HZ.map((_, r) => region(now, r) - Math.max(...steps.map((s) => region(s, r))));
  return [...trends, last.at, last.standout, ...vsPeak];
};
var sweepInputs = (model) => {
  checkMlpShape(model, "sweep-model.json");
  return inputIndexes(model, SWEEP_FEATURE_NAMES, "sweep-model.json");
};
var sweepProbability = (features, model = SWEEP_MODEL) => scoreProbability(model, sweepInputs(model), features);
var SweepDetector = class {
  constructor(onSlot, model = SWEEP_MODEL) {
    this.onSlot = onSlot;
    this.model = model;
    this.tickSums = new Float64Array(SPECTRUM_BANDS);
    this.tickFrames = 0;
    this.tickStart = null;
    this.ticks = [];
    this.ticksSinceSlot = 0;
    this.steps = [];
    this.score = 0;
    this.lastT = null;
    this.quietSlots = 0;
    /** One frame's pooled spectrum (0 to 255 per band). */
    this.push = (t, bands) => {
      if (this.tickStart === null) this.tickStart = t;
      for (let b = 0; b < SPECTRUM_BANDS; b++) this.tickSums[b] += bands[b] ?? 0;
      this.tickFrames++;
      if (t - this.tickStart < TICK_MS3 - 0.5) return;
      const tick = Array.from(this.tickSums, (sum) => Math.round(sum / this.tickFrames));
      this.tickSums.fill(0);
      this.tickFrames = 0;
      this.tickStart = nextSlotStart(this.tickStart, t, TICK_MS3);
      this.pushTick(t, tick);
    };
    /** One 50 ms tick's spectrum (0 to 255 per band), as the recorder keeps it. */
    this.pushTick = (t, bands) => {
      this.ticks.push(bands.map((v) => v * DB_PER_BYTE));
      if (this.ticks.length > TICKS_PER_STEP) this.ticks.shift();
      if (++this.ticksSinceSlot < TICKS_PER_SLOT2) return;
      this.ticksSinceSlot = 0;
      if (this.ticks.length < TICKS_PER_STEP) return;
      const step = Array.from({ length: SPECTRUM_BANDS }, (_, b) => mean(this.ticks.map((tick) => tick[b] ?? 0)));
      this.steps.push(step);
      const spaced = TICKS_PER_STEP / TICKS_PER_SLOT2 * HISTORY_STEPS;
      if (this.steps.length > spaced) this.steps.shift();
      const quiet = Math.max(...this.steps.map(mean)) - mean(step) >= GAP_DB2;
      this.quietSlots = quiet ? this.quietSlots + 1 : 0;
      if (this.quietSlots === GAP_SLOTS2) this.forgetBeforeGap();
      const every = TICKS_PER_STEP / TICKS_PER_SLOT2;
      const history = this.steps.filter((_, i) => (this.steps.length - 1 - i) % every === 0);
      const features = sweepFeatures(history);
      const probability = history.length >= MIN_STEPS ? scoreProbability(this.model, this.inputs, features) : 0;
      const dt = this.lastT === null ? TICK_MS3 * TICKS_PER_SLOT2 : t - this.lastT;
      this.lastT = t;
      this.score += (probability - this.score) * (1 - Math.exp(-dt / (probability >= this.score ? RISE_MS2 : FALL_MS2)));
      this.onSlot?.({ t, features, probability });
    };
    /** The smoothed score, 0 to 1. */
    this.getScore = () => this.score;
    this.reset = () => {
      this.tickSums.fill(0);
      this.tickFrames = 0;
      this.tickStart = null;
      this.ticks.length = 0;
      this.ticksSinceSlot = 0;
      this.steps.length = 0;
      this.score = 0;
      this.lastT = null;
      this.quietSlots = 0;
    };
    // After a gap, every step before it reads as the gap now (see riser.ts).
    this.forgetBeforeGap = () => {
      const level = this.steps[this.steps.length - 1] ?? [];
      for (let i = 0; i < this.steps.length - 1; i++) this.steps[i] = [...level];
    };
    this.inputs = sweepInputs(model);
  }
};

// src/rhythm/rhythm-model.json
var rhythm_model_default = { classes: ["four on the floor", "breakbeat", "half time"], features: ["d0", "r0_0.5", "r0_1", "r0_1.5", "r0_2", "r0_2.5", "r0_3", "r0_4", "r0_t", "r0_0.25", "r0_0.75", "d1", "r1_0.5", "r1_1", "r1_1.5", "r1_2", "r1_2.5", "r1_3", "r1_4", "r1_t", "r1_0.25", "r1_0.75", "d2", "r2_0.5", "r2_1", "r2_1.5", "r2_2", "r2_2.5", "r2_3", "r2_4", "r2_t", "r2_0.25", "r2_0.75", "d3", "r3_0.5", "r3_1", "r3_1.5", "r3_2", "r3_2.5", "r3_3", "r3_4", "r3_t", "r3_0.25", "r3_0.75", "d4", "r4_0.5", "r4_1", "r4_1.5", "r4_2", "r4_2.5", "r4_3", "r4_4", "r4_t", "r4_0.25", "r4_0.75", "ph0", "ph1", "ph2", "ph3", "ph4", "ph5"], mean: [0.78955, 0.05642, 0.55491, 0.0876, 0.61365, 0.08249, 0.53842, 0.6881, 0.01737, 0.02122, 0.06601, 1.11385, 0.2533, 0.50763, 0.28476, 0.58765, 0.27288, 0.5015, 0.68821, 0.04486, 0.05338, 0.14592, 0.97219, 0.24349, 0.40482, 0.27559, 0.4993, 0.26115, 0.40497, 0.60831, 0.03545, 0.03666, 0.1333, 1.01226, 0.29323, 0.51725, 0.3134, 0.62597, 0.30259, 0.51068, 0.6996, 0.0235, 0.02206, 0.07842, 0.96443, 0.21182, 0.61467, 0.22942, 0.69208, 0.22187, 0.6035, 0.74619, 0.021, 0.02234, 0.06054, 0.07668, 0.08614, 0.37606, 0.06971, 0.05961, 0.2082], scale: [0.38337, 0.13367, 0.39038, 0.16784, 0.38058, 0.15922, 0.39046, 0.34768, 0.05086, 0.05982, 0.12998, 0.45616, 0.24625, 0.30145, 0.24837, 0.30781, 0.24558, 0.30291, 0.2835, 0.06913, 0.08561, 0.16706, 0.49765, 0.26235, 0.31188, 0.26444, 0.32124, 0.26222, 0.3108, 0.31199, 0.06302, 0.06943, 0.16516, 0.50566, 0.30175, 0.33721, 0.30113, 0.33463, 0.29987, 0.33801, 0.31341, 0.05352, 0.05698, 0.1402, 0.47048, 0.28523, 0.35595, 0.29157, 0.33923, 0.28717, 0.35897, 0.31804, 0.05965, 0.06631, 0.13079, 0.1285, 0.14422, 0.29404, 0.12305, 0.11272, 0.22451], coef: [[0.2881, 0.1191, 0.2978, -0.4024, 0.1913, -0.0725, 0.3081, 0.2669, -0.0614, 0.1038, 0.0909, 0.0145, 0.07, -0.0329, -0.1938, -13e-4, 0.0526, 0.3067, -0.139, -0.1649, 0.1543, 0.2117, -0.322, 0.1776, -0.1468, -0.1878, 0.0321, 0.0922, 0.2046, 0.1744, -0.0835, 0.175, 0.059, 0.1461, 0.0454, 0.1305, -0.1043, 0.1276, 0.13, 0.1262, -0.0749, -0.1015, 31e-4, 0.1171, -0.2239, -0.1154, 0.2378, -0.1564, 0.2793, -0.1045, 0.2306, -0.1242, -0.2287, 71e-4, 0.1992, -0.293, -0.0626, -0.3653, -0.0871, -0.1833, -0.487], [-0.2855, -0.1522, -0.1541, 0.267, -0.117, 0.1401, -0.2171, -0.0217, -5e-3, -0.0885, -0.1239, 0.1325, -0.1336, 0.2744, 0.1979, 0.0533, -0.0736, -0.5764, 0.1115, 0.0497, -0.2573, -0.1343, -0.0557, -0.3152, 0.1749, 0.2091, 0.1776, 0.3138, -0.3846, -0.1318, 0.079, -0.1505, 0.0704, 0.1066, -0.4632, -0.2678, 0.3412, 0.2883, -0.2637, 0.2306, -0.0385, 0.088, -0.1498, -0.1163, 0.1788, -0.3653, 0.1831, 0.0358, 0.0516, 0.1186, -0.2715, 0.0431, 0.2496, -0.2003, -0.158, 0.0887, -0.0209, 0.159, 0.0167, 0.0678, 0.0984], [-26e-4, 0.0331, -0.1436, 0.1354, -0.0743, -0.0676, -0.091, -0.2452, 0.0664, -0.0153, 0.033, -0.147, 0.0636, -0.2415, -41e-4, -0.0519, 0.0209, 0.2698, 0.0275, 0.1152, 0.103, -0.0774, 0.3777, 0.1375, -0.0282, -0.0212, -0.2097, -0.406, 0.1801, -0.0426, 45e-4, -0.0245, -0.1295, -0.2527, 0.4178, 0.1373, -0.2369, -0.4159, 0.1338, -0.3568, 0.1134, 0.0136, 0.1466, -8e-4, 0.0451, 0.4807, -0.4209, 0.1206, -0.3309, -0.0141, 0.041, 0.0811, -0.0209, 0.1932, -0.0412, 0.2044, 0.0835, 0.2063, 0.0704, 0.1155, 0.3886]], intercept: [1.9216, -0.3791, -1.5425] };

// src/rhythm/rhythm-pattern.ts
var DEFAULT_RHYTHM_OPTIONS = {
  minConfidence: { "four on the floor": 0.7, breakbeat: 0.85, "two-step": 0.95 },
  partnerToleranceMs: 40,
  windowMs: 12e3
};
var RHYTHM_MODEL = rhythm_model_default;
var LAGS = [
  ["0.5", 0.5],
  ["1", 1],
  ["1.5", 1.5],
  ["2", 2],
  ["2.5", 2.5],
  ["3", 3],
  ["4", 4],
  ["t", 1 / 3],
  ["0.25", 0.25],
  ["0.75", 0.75]
];
var PHASE_BINS = 6;
var BAND_COUNT3 = 5;
var BASS = 0;
var HI = 3;
var MIN_PHASE_HITS = 4;
var repeatShare = (onsets, lagMs, toleranceMs) => {
  const last = onsets[onsets.length - 1];
  if (last === void 0) return 0;
  let considered = 0;
  let repeated = 0;
  let j = 0;
  for (const time of onsets) {
    if (time > last - lagMs + toleranceMs) break;
    considered++;
    const target = time + lagMs;
    while (j < onsets.length && (onsets[j] ?? Infinity) < target - toleranceMs) j++;
    if (j < onsets.length && Math.abs((onsets[j] ?? Infinity) - target) <= toleranceMs) repeated++;
  }
  return considered < 2 ? 0 : repeated / considered;
};
var hatPhases = (kicks, hats, periodMs) => {
  const hist = new Array(PHASE_BINS).fill(0);
  let counted = 0;
  let k = 0;
  hats.forEach((hat) => {
    while (k + 1 < kicks.length && (kicks[k + 1] ?? Infinity) <= hat) k++;
    const kick = kicks[k];
    if (kick === void 0 || kick > hat) return;
    const phase = ((hat - kick) / periodMs % 1 + 1) % 1;
    hist[Math.min(PHASE_BINS - 1, Math.floor(phase * PHASE_BINS))]++;
    counted++;
  });
  return counted >= MIN_PHASE_HITS && kicks.length >= MIN_PHASE_HITS ? hist.map((n) => n / counted) : hist.fill(0);
};
var rhythmFeatures = ({ bandOnsets, periodMs }, options = {}) => {
  const o = { ...DEFAULT_RHYTHM_OPTIONS, ...options };
  if (periodMs === null || periodMs <= 0) return null;
  const beats = o.windowMs / periodMs;
  const perBand = Array.from({ length: BAND_COUNT3 }, (_, b) => {
    const onsets = bandOnsets[b] ?? [];
    return [onsets.length / beats, ...LAGS.map(([, lag]) => repeatShare(onsets, lag * periodMs, o.partnerToleranceMs))];
  });
  return [...perBand.flat(), ...hatPhases(bandOnsets[BASS] ?? [], bandOnsets[HI] ?? [], periodMs)];
};
var checkedRhythmModels = /* @__PURE__ */ new WeakSet();
var checkRhythmModel = (model) => {
  if (checkedRhythmModels.has(model)) return;
  const what = "Rhythm model";
  const { features, mean: mean2, scale, coef, intercept, classes } = model;
  checkInputLayout(what, features, RHYTHM_MODEL.features, { mean: mean2, scale });
  coef.forEach((row, k) => checkLength(what, `coef row ${k}`, row, features.length));
  checkLength(what, "coef rows", coef, classes.length);
  checkLength(what, "intercept", intercept, classes.length);
  checkedRhythmModels.add(model);
};
var probabilities = (features, model) => {
  const logits = model.coef.map((row, k) => row.reduce((sum, w, i) => sum + w * (((features[i] ?? 0) - (model.mean[i] ?? 0)) / (model.scale[i] ?? 1)), model.intercept[k] ?? 0));
  const top = Math.max(...logits);
  const exp = logits.map((x) => Math.exp(x - top));
  const total = exp.reduce((sum, x) => sum + x, 0);
  return exp.map((x) => x / total);
};
var asClass = (name) => name === "four on the floor" || name === "breakbeat" || name === "half time" ? name : null;
var shownName = (likeliest, confidence, o) => {
  if (likeliest === "four on the floor") return confidence >= o.minConfidence["four on the floor"] ? likeliest : null;
  if (likeliest !== "breakbeat") return null;
  if (confidence >= o.minConfidence["two-step"]) return "two-step";
  return confidence >= o.minConfidence.breakbeat ? "breakbeat" : null;
};
var readRhythm = (input, options = {}, model = RHYTHM_MODEL) => {
  checkRhythmModel(model);
  const o = { ...DEFAULT_RHYTHM_OPTIONS, ...options };
  const features = rhythmFeatures(input, o);
  if (features === null) return { pattern: null, likeliest: null, confidence: 0 };
  const p = probabilities(features, model);
  const best = p.reduce((at, x, i) => x > (p[at] ?? 0) ? i : at, 0);
  const likeliest = asClass(model.classes[best]);
  const confidence = p[best] ?? 0;
  return { pattern: shownName(likeliest, confidence, o), likeliest, confidence };
};
var nameRhythm = (input, options = {}, model = RHYTHM_MODEL) => readRhythm(input, options, model).pattern;
var DEFAULT_RHYTHM_HOLD = { stepMs: 500, enterReadings: 4, leaveReadings: 6 };
var EMPTY_LABEL = { pattern: null, confidence: 0, text: "" };
var RhythmLabeler = class {
  constructor(hold = {}, options = {}, model = RHYTHM_MODEL) {
    this.model = model;
    this.shown = null;
    this.candidate = null;
    this.streak = 0;
    this.misses = 0;
    this.lastStepMs = -Infinity;
    this.label = EMPTY_LABEL;
    this.read = (input, nowMs) => {
      if (nowMs - this.lastStepMs < this.hold.stepMs) return this.label;
      this.lastStepMs = nowMs;
      const reading = readRhythm(input, this.options, this.model);
      this.step(reading.pattern);
      if (this.shown === null) {
        this.label = EMPTY_LABEL;
        return this.label;
      }
      const confidence = reading.pattern === this.shown ? reading.confidence : 0;
      this.label = { pattern: this.shown, confidence, text: this.shown };
      return this.label;
    };
    this.reset = () => {
      this.shown = null;
      this.candidate = null;
      this.streak = 0;
      this.misses = 0;
      this.lastStepMs = -Infinity;
      this.label = EMPTY_LABEL;
    };
    this.step = (pattern) => {
      this.streak = pattern === this.candidate ? this.streak + 1 : 1;
      this.candidate = pattern;
      if (pattern === this.shown) {
        this.misses = 0;
      } else if (this.shown !== null) {
        this.misses++;
        if (this.misses >= this.hold.leaveReadings) this.shown = null;
      }
      if (pattern !== null && pattern !== this.shown && this.streak >= this.hold.enterReadings) {
        this.shown = pattern;
        this.misses = 0;
      }
    };
    checkRhythmModel(model);
    this.hold = { ...DEFAULT_RHYTHM_HOLD, ...hold };
    this.options = options;
  }
};

// src/frontend/biquad.ts
var webAudioBiquad = (kind, frequencyHz, sampleRate, qDb = 1) => {
  const w0 = 2 * Math.PI * Math.min(frequencyHz, sampleRate / 2 * 0.999) / sampleRate;
  const alpha = Math.sin(w0) / (2 * 10 ** (qDb / 20));
  const cos = Math.cos(w0);
  const a0 = 1 + alpha;
  const edge = kind === "lowpass" ? (1 - cos) / 2 : (1 + cos) / 2;
  return {
    b0: edge / a0,
    b1: (kind === "lowpass" ? 1 - cos : -(1 + cos)) / a0,
    b2: edge / a0,
    a1: -2 * cos / a0,
    a2: (1 - alpha) / a0
  };
};
var Biquad = class {
  constructor(c) {
    this.c = c;
    this.x1 = 0;
    this.x2 = 0;
    this.y1 = 0;
    this.y2 = 0;
    this.process = (x) => {
      const { b0, b1, b2, a1, a2 } = this.c;
      const y = b0 * x + b1 * this.x1 + b2 * this.x2 - a1 * this.y1 - a2 * this.y2;
      this.x2 = this.x1;
      this.x1 = x;
      this.y2 = this.y1;
      this.y1 = y;
      return y;
    };
  }
};

// src/frontend/band-channel.ts
var BandChannel = class {
  constructor(spec, sampleRate) {
    this.head = 0;
    this.seen = 0;
    this.push = (x) => {
      let y = x;
      for (const filter of this.filters) y = filter.process(y);
      this.squares[this.head] = y * y;
      this.head = (this.head + 1) % this.squares.length;
      this.seen++;
    };
    /** RMS of the newest window of filtered samples, in percent of full scale. Before a full window has played it averages what there is. */
    this.read = () => {
      const count = Math.min(this.seen, this.squares.length);
      let sum = 0;
      for (let i = 0; i < count; i++) sum += this.squares[i];
      return Math.sqrt(sum / Math.max(1, count)) * 100;
    };
    const { lowHz, highHz, windowSamples } = spec;
    this.filters = [
      new Biquad(webAudioBiquad("highpass", lowHz, sampleRate)),
      new Biquad(webAudioBiquad("highpass", lowHz, sampleRate)),
      new Biquad(webAudioBiquad("lowpass", highHz, sampleRate)),
      new Biquad(webAudioBiquad("lowpass", highHz, sampleRate))
    ];
    this.squares = new Float64Array(windowSamples);
  }
};

// src/frontend/band-levels.ts
var BandLevels = class {
  constructor(sampleRate, bands = ONSET_BANDS) {
    this.push = (samples) => {
      for (let i = 0; i < samples.length; i++) {
        const x = samples[i];
        for (const channel of this.channels) channel.push(x);
      }
    };
    this.read = () => this.channels.map((channel) => channel.read());
    this.channels = bands.map((spec) => new BandChannel(spec, sampleRate));
  }
};

// src/frontend/fft.ts
var fft = (re, im) => {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = -2 * Math.PI / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const wr = Math.cos(step * k);
        const wi = Math.sin(step * k);
        const a = start + k;
        const b = a + half;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] = re[a] + xr;
        im[a] = im[a] + xi;
      }
    }
  }
};

// src/frontend/spectrum.ts
var MIN_DB = -100;
var MAX_DB = -30;
var BLACKMAN_ALPHA = 0.16;
var SpectrumAnalyser = class {
  constructor(fftSize = 512, smoothing = 0.2) {
    this.fftSize = fftSize;
    this.smoothing = smoothing;
    this.head = 0;
    this.push = (samples) => {
      for (let i = 0; i < samples.length; i++) {
        this.ring[this.head] = samples[i];
        this.head = (this.head + 1) % this.fftSize;
      }
    };
    /** The i-th newest-window sample, oldest first. */
    this.at = (i) => this.ring[(this.head + i) % this.fftSize];
    /** Mean distance of the byte time-domain data from its midpoint (128): what AudioAnalyser calls the energy. 0 for silence. */
    this.energy = () => {
      let sum = 0;
      for (let i = 0; i < this.fftSize; i++) {
        const byte = Math.min(255, Math.max(0, Math.floor(128 * (1 + this.at(i)))));
        sum += Math.abs(byte - 128);
      }
      return sum / this.fftSize;
    };
    /** The byte frequency data. Not a copy: read it before the next call. Call once per frame, the smoothing runs across calls. */
    this.read = () => {
      for (let i = 0; i < this.fftSize; i++) {
        this.re[i] = this.at(i) * this.window[i];
        this.im[i] = 0;
      }
      fft(this.re, this.im);
      for (let k = 0; k < this.binCount; k++) {
        const magnitude = Math.hypot(this.re[k], this.im[k]) / this.fftSize;
        this.smoothed[k] = this.smoothing * this.smoothed[k] + (1 - this.smoothing) * magnitude;
        const db = 20 * Math.log10(Math.max(this.smoothed[k], 1e-12));
        this.bytes[k] = Math.min(255, Math.max(0, Math.floor(255 * (db - MIN_DB) / (MAX_DB - MIN_DB))));
      }
      return this.bytes;
    };
    this.binCount = fftSize / 2;
    this.ring = new Float64Array(fftSize);
    this.window = Float64Array.from({ length: fftSize }, (_, i) => {
      const phase = i / fftSize;
      return (1 - BLACKMAN_ALPHA) / 2 - 0.5 * Math.cos(2 * Math.PI * phase) + BLACKMAN_ALPHA / 2 * Math.cos(4 * Math.PI * phase);
    });
    this.re = new Float64Array(fftSize);
    this.im = new Float64Array(fftSize);
    this.smoothed = new Float64Array(this.binCount);
    this.bytes = new Uint8Array(this.binCount);
  }
};

// src/frontend/front-end.ts
var FrontEnd = class {
  constructor(sampleRate, { spectrum = true, fftSize = 512, smoothing = 0.2 } = {}) {
    this.push = (samples) => {
      this.bands.push(samples);
      this.analyser.push(samples);
    };
    /** `withSpectrum` overrides the constructor's `spectrum` for this read (a no-op when the front end was built without one). */
    this.read = (withSpectrum = true) => {
      const reading = { levels: this.bands.read(), energy: this.analyser.energy() };
      if (this.reducer && withSpectrum) reading.spectrum = this.reducer.reduce(this.analyser.read());
      return reading;
    };
    this.bands = new BandLevels(sampleRate);
    this.analyser = new SpectrumAnalyser(fftSize, smoothing);
    this.reducer = spectrum ? new SpectrumReducer(sampleRate, this.analyser.binCount) : null;
  }
};

// src/driver/analysers.ts
var createAnalysers = (clock) => {
  const tempoTracker = new TempoTracker();
  const sectionTracker = new SectionTracker();
  return {
    beatMonitor: new BeatMonitor(clock),
    tempoTracker,
    beatGrid: new BeatGrid(tempoTracker, {}, BEAT_NET_MODEL),
    sectionTracker,
    drumHits: new DrumHits(),
    riserDetector: new RiserDetector(),
    sweepDetector: new SweepDetector(),
    sectionModelReady: loadSectionModel().then(sectionTracker.setModel)
  };
};

// src/driver/audio-feed.ts
var DEFAULT_FEED_SETTINGS = { sensitivity: 2, ignoreMs: 250, enabledBands: DEFAULT_ENABLED_BANDS, decayMs: 300 };
var AudioFeed = class {
  constructor(analysers, options = {}) {
    this.analysers = analysers;
    this.options = options;
    this.onsetDetector = new OnsetDetector(ONSET_BANDS.length);
    this.heardSound = false;
    this.ranRiserAndSweep = true;
    /** Whether the next frame should carry the pooled spectrum. */
    this.wantsSpectrum = () => this.options.readsRiserAndSweep?.() ?? true;
    /** True until the first frame with sound, e.g. while a browser audio context waits for a click. */
    this.isSilent = () => !this.heardSound;
    /** Run one frame through every analyser. */
    this.push = ({ t, deltaMs, levels, energy, spectrum }) => {
      const { beatMonitor, tempoTracker, beatGrid, sectionTracker, drumHits, riserDetector, sweepDetector } = this.analysers;
      const { sensitivity, ignoreMs, enabledBands, decayMs } = this.options.settings?.() ?? DEFAULT_FEED_SETTINGS;
      const onset = this.onsetDetector.update(levels, deltaMs, energy, {
        enabledBands,
        sensitivity,
        ignoreMs,
        decayMs,
        // With no steady rhythm (no music, or a fan), the detector's noise gates come on; see OnsetDetectorOptions.
        rhythm: tempoTracker.getReading() !== null
      });
      beatMonitor.record({ t, bands: onset.bands, beatBand: onset.beatBand, rebandTo: onset.rebandTo });
      if (!this.heardSound && energy) this.heardSound = true;
      if (this.heardSound) {
        drumHits.push(t, levels, deltaMs, DRUM_SENSITIVITY);
        const reads = this.wantsSpectrum();
        if (reads && !this.ranRiserAndSweep) {
          riserDetector.reset();
          sweepDetector.reset();
        }
        this.ranRiserAndSweep = reads;
        if (reads) {
          riserDetector.push(t, levels);
          if (spectrum) sweepDetector.push(t, spectrum);
        }
      }
      tempoTracker.push(t, levels);
      beatGrid.push(t, levels);
      sectionTracker.push({ t, levels, beat: onset.analysisBeat, bpm: tempoTracker.getBpm() });
      return { onset };
    };
  }
};

// src/driver/analyze.ts
var analyze = async (input, options = {}) => {
  const { fps = 60, ...feedOptions } = options;
  let now = 0;
  const analysers = createAnalysers(() => now);
  await analysers.sectionModelReady;
  const feed = new AudioFeed(analysers, feedOptions);
  const frameMs = 1e3 / fps;
  const frames = [];
  const run = (frame) => {
    now = frame.t;
    const { onset } = feed.push(frame);
    frames.push({
      t: frame.t,
      levels: frame.levels,
      beat: onset.beat.fresh,
      beatBand: onset.beatBand,
      bpm: analysers.tempoTracker.getBpm(),
      section: analysers.sectionTracker.getState().section,
      riser: analysers.riserDetector.getScore(),
      sweep: analysers.sweepDetector.getScore()
    });
  };
  if ("levels" in input) {
    input.levels.forEach((levels, f) => run({ t: f * frameMs, deltaMs: frameMs, levels: [...levels], energy: 1 }));
    return { frames, analysers };
  }
  const { pcm, sampleRate } = input;
  const frontEnd = new FrontEnd(sampleRate, { spectrum: feed.wantsSpectrum() });
  const count = Math.floor(pcm.length / sampleRate * fps);
  let fed = 0;
  for (let f = 0; f < count; f++) {
    const end = Math.floor(f * sampleRate / fps);
    frontEnd.push(pcm.slice(fed, end));
    fed = end;
    const { levels, energy, spectrum } = frontEnd.read();
    run({ t: f * frameMs, deltaMs: frameMs, levels, energy, spectrum });
  }
  return { frames, analysers };
};

// src/worklet/frame-message.ts
var CAPTURE_HZ = 60;
var PROCESSOR_NAME = "beatsense-capture";
var HEADER = 3;
var BANDS7 = ONSET_BANDS.length;
var packFrame = ({ index, levels, energy, spectrum }) => {
  const out = new Float64Array(HEADER + BANDS7 + (spectrum ? SPECTRUM_BANDS : 0));
  out[0] = index;
  out[1] = energy;
  out[2] = spectrum ? 1 : 0;
  for (let b = 0; b < BANDS7; b++) out[HEADER + b] = levels[b] ?? 0;
  if (spectrum) for (let i = 0; i < SPECTRUM_BANDS; i++) out[HEADER + BANDS7 + i] = spectrum[i] ?? 0;
  return out;
};
var unpackFrame = (packed) => {
  const frame = { index: packed[0] ?? 0, energy: packed[1] ?? 0, levels: Array.from(packed.subarray(HEADER, HEADER + BANDS7)) };
  if (packed[2] === 1) frame.spectrum = Uint8Array.from(packed.subarray(HEADER + BANDS7, HEADER + BANDS7 + SPECTRUM_BANDS));
  return frame;
};
var toAudioFrame = ({ index, levels, energy, spectrum }, hz = CAPTURE_HZ) => {
  const frame = { t: index * 1e3 / hz, deltaMs: 1e3 / hz, levels, energy };
  if (spectrum) frame.spectrum = spectrum;
  return frame;
};

// src/worklet/frame-emitter.ts
var view = (block, from, to) => block instanceof Float32Array || block instanceof Float64Array ? block.subarray(from, to) : Array.from(block).slice(from, to);
var FrameEmitter = class {
  constructor(sampleRate, hz = CAPTURE_HZ) {
    this.sampleRate = sampleRate;
    this.hz = hz;
    this.samples = 0;
    this.next = 1;
    this.wantsSpectrum = true;
    /** Whether frames carry the pooled spectrum (an FFT a frame). Turn it off while nothing reads the riser and sweep. */
    this.setSpectrum = (on) => {
      this.wantsSpectrum = on;
    };
    this.endOfFrame = (n) => Math.floor(n * this.sampleRate / this.hz);
    /** Feed a block of mono samples; returns the frames that ended inside it, in order. */
    this.push = (block) => {
      const frames = [];
      let from = 0;
      while (from < block.length) {
        const room = this.endOfFrame(this.next) - this.samples;
        const take = Math.min(block.length - from, Math.max(0, room));
        if (take > 0) {
          this.frontEnd.push(view(block, from, from + take));
          this.samples += take;
          from += take;
        }
        if (this.samples < this.endOfFrame(this.next)) continue;
        const { levels, energy, spectrum } = this.frontEnd.read(this.wantsSpectrum);
        const frame = { index: this.next, levels, energy };
        if (spectrum) frame.spectrum = Uint8Array.from(spectrum);
        frames.push(frame);
        this.next++;
      }
      return frames;
    };
    this.frontEnd = new FrontEnd(sampleRate);
  }
};

// src/source/audio-source.ts
var MIC_CONSTRAINTS = { autoGainControl: false, noiseSuppression: false, echoCancellation: false };
var AudioSource = class {
  constructor(options) {
    this.options = options;
    this.node = null;
    this.stream = null;
    this.listeners = /* @__PURE__ */ new Set();
    this.spectrum = true;
    this.start = async () => {
      if (this.node) return;
      const { context, workletUrl } = this.options;
      await context.audioWorklet.addModule(workletUrl);
      const node = new AudioWorkletNode(context, PROCESSOR_NAME, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      node.port.onmessage = ({ data }) => {
        const frame = unpackFrame(data);
        this.listeners.forEach((listener) => listener(frame));
      };
      const mute = context.createGain();
      mute.gain.value = 0;
      node.connect(mute);
      mute.connect(context.destination);
      this.node = node;
      this.sendSpectrum();
    };
    /**
     * Open the microphone and return its source node, for the caller to route (through a volume, an analyser) into `input`. Calling it
     * again (a denied microphone allowed later, a track the system ended) first stops the tracks it opened before, so only one is live.
     * `getUserMedia` is called before anything is awaited, so a call from a tap handler still counts as that tap.
     */
    this.connectMicrophone = async () => {
      this.stopMicrophone();
      const getUserMedia = this.options.getUserMedia ?? ((constraints) => navigator.mediaDevices.getUserMedia(constraints));
      const stream = await getUserMedia({ audio: MIC_CONSTRAINTS });
      this.stream = stream;
      return this.options.context.createMediaStreamSource(stream);
    };
    /** Stop the microphone's tracks, if it is open. */
    this.stopMicrophone = () => {
      this.stream?.getTracks().forEach((track) => track.stop());
      this.stream = null;
    };
    this.onFrame = (listener) => {
      this.listeners.add(listener);
      return () => this.listeners.delete(listener);
    };
    /** Whether frames carry the pooled spectrum (an FFT a frame): only while the riser and sweep are read. */
    this.setSpectrum = (on) => {
      if (on === this.spectrum) return;
      this.spectrum = on;
      this.sendSpectrum();
    };
    this.stop = () => {
      this.stopMicrophone();
      this.node?.disconnect();
      if (this.node) this.node.port.onmessage = null;
      this.node = null;
      this.listeners.clear();
    };
    this.sendSpectrum = () => {
      const command = { type: "spectrum", on: this.spectrum };
      this.node?.port.postMessage(command);
    };
  }
  get context() {
    return this.options.context;
  }
  /** The node to connect audio to. Throws before `start`. */
  get input() {
    if (!this.node) throw new Error("AudioSource is not started");
    return this.node;
  }
};

// src/host/analysis-host.ts
var AnalysisHost = class {
  constructor() {
    this.settings = DEFAULT_FEED_SETTINGS;
    this.spectrum = true;
    this.now = 0;
    this.setSettings = (settings) => {
      this.settings = settings;
    };
    /** Whether the riser and sweep are read (and so the spectrum is wanted). */
    this.setSpectrum = (on) => {
      this.spectrum = on;
    };
    this.push = (frame) => {
      const audioFrame = toAudioFrame(frame);
      this.now = audioFrame.t;
      const { onset } = this.feed.push(audioFrame);
      const { tempoTracker, sectionTracker, riserDetector, sweepDetector } = this.analysers;
      return {
        t: audioFrame.t,
        levels: audioFrame.levels,
        beat: onset.beat.fresh,
        beatBand: onset.beatBand,
        bpm: tempoTracker.getBpm(),
        section: sectionTracker.getState().section,
        riser: riserDetector.getScore(),
        sweep: sweepDetector.getScore()
      };
    };
    this.analysers = createAnalysers(() => this.now);
    this.feed = new AudioFeed(this.analysers, { settings: () => this.settings, readsRiserAndSweep: () => this.spectrum });
  }
};

// src/host/client.ts
var listenerSet = () => {
  const listeners = /* @__PURE__ */ new Set();
  return {
    add: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit: (reading) => listeners.forEach((listener) => listener(reading))
  };
};
var createWorkerClient = (worker) => {
  const { add, emit } = listenerSet();
  worker.onmessage = ({ data }) => emit(data.reading);
  return {
    mode: "worker",
    host: null,
    push: (frame) => {
      const packed = packFrame(frame);
      worker.postMessage({ type: "frame", packed }, [packed.buffer]);
    },
    setSettings: (settings) => worker.postMessage({ type: "settings", settings }),
    setSpectrum: (on) => worker.postMessage({ type: "spectrum", on }),
    onReading: add,
    terminate: () => worker.terminate()
  };
};
var createThreadClient = (host = new AnalysisHost()) => {
  const { add, emit } = listenerSet();
  return {
    mode: "thread",
    host,
    push: (frame) => emit(host.push(frame)),
    setSettings: host.setSettings,
    setSpectrum: host.setSpectrum,
    onReading: add,
    terminate: () => void 0
  };
};
var createAnalysisClient = (createWorker) => {
  if (!createWorker) return createThreadClient();
  try {
    return createWorkerClient(createWorker());
  } catch {
    return createThreadClient();
  }
};

// src/host/worker-entry.ts
var serveAnalysis = (scope) => {
  const host = new AnalysisHost();
  scope.onmessage = ({ data }) => {
    if (data.type === "settings") host.setSettings(data.settings);
    else if (data.type === "spectrum") host.setSpectrum(data.on);
    else scope.postMessage({ type: "reading", reading: host.push(unpackFrame(data.packed)) });
  };
  return host;
};

// src/visuals/visual-meter.ts
var MIDPOINT = 128;
var COMPACT_AT = 512;
var VisualMeter = class {
  constructor({ sampleRate, binCount, bandCount = 8, averageMs = 2e3, maxHz = 16e3 }) {
    this.values = [];
    this.spans = [];
    this.head = 0;
    this.sum = 0;
    this.total = 0;
    this.read = (timeDomain, frequency, deltaMs) => {
      const { reading, edges } = this;
      let distance = 0;
      for (let i = 0; i < timeDomain.length; i++) distance += Math.abs(timeDomain[i] - MIDPOINT);
      reading.energy = timeDomain.length === 0 ? 0 : distance / timeDomain.length;
      reading.energyAverage = this.average(reading.energy, deltaMs);
      for (let band = 0; band < reading.bands.length; band++) {
        const from = edges[band];
        const to = edges[band + 1];
        let sum = 0;
        for (let bin = from; bin < to; bin++) sum += frequency[bin] ?? 0;
        reading.bands[band] = sum / (to - from);
      }
      return reading;
    };
    /** Time-weighted mean of the recent energies: the newest frame always counts, older ones until they fall out of the window. */
    this.average = (value, deltaMs) => {
      this.values.push(value);
      this.spans.push(deltaMs);
      this.sum += value * deltaMs;
      this.total += deltaMs;
      while (this.head < this.values.length - 1 && this.total - this.spans[this.head] >= this.averageMs) {
        this.sum -= this.values[this.head] * this.spans[this.head];
        this.total -= this.spans[this.head];
        this.head++;
      }
      if (this.head >= COMPACT_AT) {
        this.values = this.values.slice(this.head);
        this.spans = this.spans.slice(this.head);
        this.head = 0;
      }
      return this.total > 0 ? this.sum / this.total : value;
    };
    const usable = Math.min(binCount, Math.round(maxHz / (sampleRate / 2) * binCount));
    if (bandCount < 1 || usable < bandCount) throw new RangeError("VisualMeter needs at least one bin per band");
    this.averageMs = averageMs;
    this.edges = new Int32Array(bandCount + 1);
    for (let band = 1; band <= bandCount; band++) {
      const wanted = Math.round(usable * (band / bandCount) ** 2);
      this.edges[band] = band === bandCount ? usable : Math.min(Math.max(wanted, this.edges[band - 1] + 1), usable - (bandCount - band));
    }
    this.reading = { energy: 0, energyAverage: 0, bands: new Float64Array(bandCount) };
  }
};
export {
  AnalysisHost,
  AudioFeed,
  AudioSource,
  BEAT_ACTIVE_LEVEL,
  BEAT_NET_MODEL,
  BandLevels,
  BeatGrid,
  BeatMonitor,
  Biquad,
  CAPTURE_HZ,
  DEFAULT_ENABLED_BANDS,
  DEFAULT_FEED_SETTINGS,
  DEFAULT_GRID_OPTIONS,
  DEFAULT_ONSET_OPTIONS,
  DEFAULT_PATTERN_OPTIONS,
  DEFAULT_RHYTHM_HOLD,
  DEFAULT_RHYTHM_OPTIONS,
  DEFAULT_TEMPO_OPTIONS,
  DRUM_CENTER_HZ,
  DRUM_HIT_MODEL,
  DRUM_KINDS,
  DRUM_SENSITIVITY,
  DrumHits,
  FrameEmitter,
  FrontEnd,
  MAX_BAND_WINDOW_SAMPLES,
  MIC_CONSTRAINTS,
  NO_BEAT,
  ONSET_BANDS,
  OnsetDetector,
  PROCESSOR_NAME,
  RHYTHM_MODEL,
  RISER_MODEL,
  RhythmLabeler,
  RiserDetector,
  RollReader,
  SPECTRUM_BANDS,
  SWEEP_MODEL,
  SectionTracker,
  SpectrumAnalyser,
  SpectrumReducer,
  SweepDetector,
  TempoTracker,
  VisualMeter,
  analyze,
  buildSectionLog,
  checkDrumModel,
  checkInputLayout,
  checkLength,
  checkMlpShape,
  checkRhythmModel,
  createAnalysers,
  createAnalysisClient,
  createThreadClient,
  createWorkerClient,
  defaultDrumThresholds,
  dense,
  estimateTempo,
  fit,
  forward,
  inputIndexes,
  isValidBandSelection,
  loadSectionModel,
  nameRhythm,
  packFrame,
  readRhythm,
  riserProbability,
  rollLevel,
  scoreProbability,
  serveAnalysis,
  sigmoid,
  standardize,
  sweepProbability,
  toAudioFrame,
  unpackFrame,
  webAudioBiquad
};
