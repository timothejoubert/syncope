// src/frontend/biquad.ts
var webAudioBiquad = (kind, frequencyHz, sampleRate2, qDb = 1) => {
  const w0 = 2 * Math.PI * Math.min(frequencyHz, sampleRate2 / 2 * 0.999) / sampleRate2;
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

// src/onset/onset-bands.ts
var ONSET_BANDS = [
  { label: "bass", lowHz: 40, highHz: 150, windowSamples: 2048 },
  { label: "lo", lowHz: 150, highHz: 500, windowSamples: 1024 },
  { label: "mid", lowHz: 500, highHz: 2e3, windowSamples: 1024 },
  { label: "hi", lowHz: 2e3, highHz: 6e3, windowSamples: 1024 },
  { label: "air", lowHz: 6e3, highHz: 16e3, windowSamples: 1024 }
];
var MAX_BAND_WINDOW_SAMPLES = Math.max(...ONSET_BANDS.map(({ windowSamples }) => windowSamples));

// src/frontend/band-channel.ts
var BandChannel = class {
  constructor(spec, sampleRate2) {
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
      new Biquad(webAudioBiquad("highpass", lowHz, sampleRate2)),
      new Biquad(webAudioBiquad("highpass", lowHz, sampleRate2)),
      new Biquad(webAudioBiquad("lowpass", highHz, sampleRate2)),
      new Biquad(webAudioBiquad("lowpass", highHz, sampleRate2))
    ];
    this.squares = new Float64Array(windowSamples);
  }
};

// src/frontend/band-levels.ts
var BandLevels = class {
  constructor(sampleRate2, bands = ONSET_BANDS) {
    this.push = (samples) => {
      for (let i = 0; i < samples.length; i++) {
        const x = samples[i];
        for (const channel of this.channels) channel.push(x);
      }
    };
    this.read = () => this.channels.map((channel) => channel.read());
    this.channels = bands.map((spec) => new BandChannel(spec, sampleRate2));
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

// src/risers/tick-extras.ts
var BANDS = ONSET_BANDS.length;
var SPECTRUM_BANDS = 40;
var SPECTRUM_LOW_HZ = 40;
var SPECTRUM_HIGH_HZ = 16e3;
var spectrumEdgesHz = () => {
  const ratio = SPECTRUM_HIGH_HZ / SPECTRUM_LOW_HZ;
  return Array.from({ length: SPECTRUM_BANDS + 1 }, (_, i) => Math.round(SPECTRUM_LOW_HZ * ratio ** (i / SPECTRUM_BANDS) * 10) / 10);
};

// src/risers/spectrum-reducer.ts
var SpectrumReducer = class {
  constructor(sampleRate2, binCount) {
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
    const binHz = sampleRate2 / 2 / binCount;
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

// src/frontend/front-end.ts
var FrontEnd = class {
  constructor(sampleRate2, { spectrum = true, fftSize = 512, smoothing = 0.2 } = {}) {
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
    this.bands = new BandLevels(sampleRate2);
    this.analyser = new SpectrumAnalyser(fftSize, smoothing);
    this.reducer = spectrum ? new SpectrumReducer(sampleRate2, this.analyser.binCount) : null;
  }
};

// src/worklet/frame-message.ts
var CAPTURE_HZ = 60;
var PROCESSOR_NAME = "beatsense-capture";
var HEADER = 3;
var BANDS2 = ONSET_BANDS.length;
var packFrame = ({ index, levels, energy, spectrum }) => {
  const out = new Float64Array(HEADER + BANDS2 + (spectrum ? SPECTRUM_BANDS : 0));
  out[0] = index;
  out[1] = energy;
  out[2] = spectrum ? 1 : 0;
  for (let b = 0; b < BANDS2; b++) out[HEADER + b] = levels[b] ?? 0;
  if (spectrum) for (let i = 0; i < SPECTRUM_BANDS; i++) out[HEADER + BANDS2 + i] = spectrum[i] ?? 0;
  return out;
};

// src/worklet/frame-emitter.ts
var view = (block, from, to) => block instanceof Float32Array || block instanceof Float64Array ? block.subarray(from, to) : Array.from(block).slice(from, to);
var FrameEmitter = class {
  constructor(sampleRate2, hz = CAPTURE_HZ) {
    this.sampleRate = sampleRate2;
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
    this.frontEnd = new FrontEnd(sampleRate2);
  }
};

// src/worklet/processor.ts
var CaptureProcessor = class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.emitter = new FrameEmitter(sampleRate);
    this.mono = new Float32Array(128);
    this.process = (inputs) => {
      const channels = inputs[0];
      const first = channels?.[0];
      if (!channels || !first) return true;
      const block = channels.length === 1 ? first : this.mix(channels, first.length);
      this.emitter.push(block).forEach((frame) => {
        const packed = packFrame(frame);
        this.port.postMessage(packed, [packed.buffer]);
      });
      return true;
    };
    this.mix = (channels, length) => {
      const out = length === this.mono.length ? this.mono : new Float32Array(length);
      out.fill(0);
      channels.forEach((channel) => {
        for (let i = 0; i < length; i++) out[i] = (out[i] ?? 0) + (channel[i] ?? 0) / channels.length;
      });
      return out;
    };
    this.port.onmessage = ({ data }) => {
      if (data.type === "spectrum") this.emitter.setSpectrum(data.on);
    };
  }
};
registerProcessor(PROCESSOR_NAME, CaptureProcessor);
