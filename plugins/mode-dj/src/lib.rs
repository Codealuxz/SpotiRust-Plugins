use spotirust_plugin::prelude::*;

/// Tempo : flux d'énergie des attaques, autocorrélé sur quelques secondes.
/// Tonalité : chromagramme accumulé, comparé aux profils de Krumhansl des 24 tonalités.
/// Le son passe sans être modifié.
const HOP: usize = 256;
const ONSET_SECONDS: f32 = 8.0;
const MIN_BPM: f32 = 70.0;
const MAX_BPM: f32 = 180.0;
const DECIMATE: usize = 4;
const TEMPO_CENTER: f32 = 120.0;
const TEMPO_SPREAD: f32 = 0.9;
const CHROMA_FFT: usize = 4096;
const CHROMA_LOW_HZ: f32 = 60.0;
const CHROMA_HIGH_HZ: f32 = 2_000.0;
const MAJOR: [f32; 12] = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR: [f32; 12] = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

struct Dj {
    sample_rate: f32,
    low: Biquad,
    hop_energy: f32,
    hop_low: f32,
    hop_count: usize,
    previous: [f32; 2],
    onsets: Vec<f32>,
    onset_write: usize,
    onset_filled: usize,
    hops_since_tempo: usize,
    bpm: f32,
    bpm_confidence: f32,
    decimate_sum: f32,
    decimate_count: usize,
    spectrum: Spectrum,
    chroma: [f32; 12],
    key: f32,
    key_confidence: f32,
    analysed: f32,
}

impl Default for Dj {
    fn default() -> Self {
        Self {
            sample_rate: 0.0,
            low: Biquad::default(),
            hop_energy: 0.0,
            hop_low: 0.0,
            hop_count: 0,
            previous: [0.0; 2],
            onsets: Vec::new(),
            onset_write: 0,
            onset_filled: 0,
            hops_since_tempo: 0,
            bpm: 0.0,
            bpm_confidence: 0.0,
            decimate_sum: 0.0,
            decimate_count: 0,
            spectrum: Spectrum::new(CHROMA_FFT, CHROMA_FFT / 2),
            chroma: [0.0; 12],
            key: -1.0,
            key_confidence: 0.0,
            analysed: 0.0,
        }
    }
}

impl Dj {
    fn hops_per_second(&self) -> f32 {
        self.sample_rate / HOP as f32
    }

    fn end_of_hop(&mut self) {
        let energies = [(self.hop_energy / HOP as f32 + 1e-9).ln(), (self.hop_low / HOP as f32 + 1e-9).ln()];
        // Seules les montées comptent : une attaque, pas une note qui s'éteint.
        let onset = (energies[0] - self.previous[0]).max(0.0) + 1.5 * (energies[1] - self.previous[1]).max(0.0);
        self.previous = energies;
        self.hop_energy = 0.0;
        self.hop_low = 0.0;
        self.hop_count = 0;
        if self.onsets.is_empty() {
            return;
        }
        let length = self.onsets.len();
        self.onsets[self.onset_write] = onset;
        self.onset_write = (self.onset_write + 1) % length;
        self.onset_filled = (self.onset_filled + 1).min(length);
        self.hops_since_tempo += 1;
        if self.hops_since_tempo as f32 >= self.hops_per_second() && self.onset_filled as f32 >= self.hops_per_second() * 4.0 {
            self.hops_since_tempo = 0;
            self.estimate_tempo();
        }
    }

    fn estimate_tempo(&mut self) {
        let rate = self.hops_per_second();
        let length = self.onsets.len();
        let count = self.onset_filled;
        let start = (self.onset_write + length - count) % length;
        let at = |index: usize| self.onsets[(start + index) % length];
        let mean = (0..count).map(at).sum::<f32>() / count as f32;
        let min_lag = (60.0 * rate / MAX_BPM).floor() as usize;
        let max_lag = ((60.0 * rate / MIN_BPM).ceil() as usize).min(count / 2);
        if max_lag <= min_lag + 2 {
            return;
        }
        let score = |lag: usize| {
            let mut sum = 0.0;
            for index in lag..count {
                sum += (at(index) - mean) * (at(index - lag) - mean);
            }
            sum / (count - lag) as f32
        };
        let scores: Vec<f32> = (min_lag..=max_lag).map(score).collect();
        // Un rythme régulier se répète aussi au double de sa période : sans préférence pour les tempos courants,
        // un titre à 150 serait lu à 75. Le poids favorise la zone autour de 120.
        let prior = |lag: usize| {
            let octaves = (60.0 * rate / lag as f32 / TEMPO_CENTER).log2() / TEMPO_SPREAD;
            (-0.5 * octaves * octaves).exp()
        };
        let best = (0..scores.len()).max_by(|&a, &b| (scores[a] * prior(min_lag + a)).total_cmp(&(scores[b] * prior(min_lag + b)))).unwrap_or(0);
        let peak = scores[best];
        if peak <= 0.0 {
            return;
        }
        // Interpolation parabolique : un tempo plus fin que le pas d'une trame d'analyse.
        let shift = if best > 0 && best + 1 < scores.len() {
            let (left, right) = (scores[best - 1], scores[best + 1]);
            let curve = left - 2.0 * peak + right;
            if curve.abs() > f32::EPSILON { 0.5 * (left - right) / curve } else { 0.0 }
        } else {
            0.0
        };
        let lag = (min_lag + best) as f32 + shift;
        let average = scores.iter().map(|value| value.max(0.0)).sum::<f32>() / scores.len() as f32;
        self.bpm = 60.0 * rate / lag;
        self.bpm_confidence = ((peak / (average + 1e-9) - 1.0) / 3.0).clamp(0.0, 1.0);
    }

    fn chroma_frame(&mut self) {
        let decimated_rate = self.sample_rate / DECIMATE as f32;
        let magnitudes = self.spectrum.magnitudes();
        let mut frame = [0.0_f32; 12];
        for (bin, &magnitude) in magnitudes.iter().enumerate().skip(1) {
            let frequency = bin as f32 * decimated_rate / CHROMA_FFT as f32;
            if !(CHROMA_LOW_HZ..=CHROMA_HIGH_HZ).contains(&frequency) {
                continue;
            }
            let note = (12.0 * (frequency / 440.0).log2() + 69.0).round() as i32;
            frame[note.rem_euclid(12) as usize] += magnitude * magnitude;
        }
        let total: f32 = frame.iter().sum();
        if total < 1e-7 {
            return;
        }
        for (pitch, value) in frame.iter().enumerate() {
            self.chroma[pitch] = self.chroma[pitch] * 0.985 + value / total;
        }
        self.estimate_key();
    }

    fn estimate_key(&mut self) {
        let correlate = |profile: &[f32; 12], tonic: usize| {
            let mean_profile = profile.iter().sum::<f32>() / 12.0;
            let mean_chroma = self.chroma.iter().sum::<f32>() / 12.0;
            let (mut cross, mut a, mut b) = (0.0, 0.0, 0.0);
            for pitch in 0..12 {
                let x = self.chroma[(pitch + tonic) % 12] - mean_chroma;
                let y = profile[pitch] - mean_profile;
                cross += x * y;
                a += x * x;
                b += y * y;
            }
            cross / (a * b).sqrt().max(1e-9)
        };
        let mut scores: Vec<(usize, f32)> = (0..24).map(|key| (key, correlate(if key < 12 { &MAJOR } else { &MINOR }, key % 12))).collect();
        scores.sort_by(|a, b| b.1.total_cmp(&a.1));
        self.key = scores[0].0 as f32;
        self.key_confidence = ((scores[0].1 - scores[1].1) * 8.0).clamp(0.0, 1.0) * scores[0].1.max(0.0);
    }
}

impl Effect for Dj {
    fn params() -> Vec<Param> {
        Vec::new()
    }

    fn outputs() -> Vec<Output> {
        vec![
            Output::new("bpm", "Tempo"),
            Output::new("bpm_confidence", "Fiabilité du tempo"),
            Output::new("key", "Tonalité (0-11 majeur, 12-23 mineur)"),
            Output::new("key_confidence", "Fiabilité de la tonalité"),
            Output::new("seconds", "Secondes analysées"),
        ]
    }

    fn prepare(&mut self, sample_rate: f32) {
        self.sample_rate = sample_rate;
        self.low.set(FilterShape::LowPass, sample_rate, 150.0, 0.7);
        self.onsets = vec![0.0; (ONSET_SECONDS * sample_rate / HOP as f32) as usize];
        self.reset();
    }

    fn set(&mut self, _id: &str, _value: f32) {}

    fn reset(&mut self) {
        self.onsets.fill(0.0);
        self.onset_write = 0;
        self.onset_filled = 0;
        self.hops_since_tempo = 0;
        self.bpm = 0.0;
        self.bpm_confidence = 0.0;
        self.chroma = [0.0; 12];
        self.key = -1.0;
        self.key_confidence = 0.0;
        self.analysed = 0.0;
        self.spectrum.clear();
        self.low.reset();
    }

    fn process(&mut self, frame: [f32; 2]) -> [f32; 2] {
        let mono = 0.5 * (frame[0] + frame[1]);
        let low = self.low.process(mono);
        self.hop_energy += mono * mono;
        self.hop_low += low * low;
        self.hop_count += 1;
        if self.hop_count == HOP {
            self.end_of_hop();
        }
        self.decimate_sum += mono;
        self.decimate_count += 1;
        if self.decimate_count == DECIMATE {
            let sample = self.decimate_sum / DECIMATE as f32;
            self.decimate_sum = 0.0;
            self.decimate_count = 0;
            if self.spectrum.push(sample) {
                self.chroma_frame();
            }
        }
        if mono.abs() > 1e-4 {
            self.analysed += 1.0 / self.sample_rate;
        }
        frame
    }

    fn publish(&mut self, values: &mut [f32]) {
        values.copy_from_slice(&[self.bpm, self.bpm_confidence, self.key, self.key_confidence, self.analysed]);
    }
}

export_effect!(Dj);

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f32 = 48_000.0;

    fn run(seconds: f32, bpm: f32, notes: &[f32]) -> Dj {
        let mut dj = Dj::default();
        dj.prepare(RATE);
        let beat = (60.0 / bpm * RATE) as usize;
        for index in 0..(seconds * RATE) as usize {
            let time = index as f32 / RATE;
            let since_beat = (index % beat) as f32 / RATE;
            let kick = (-since_beat * 30.0).exp() * (2.0 * core::f32::consts::PI * 60.0 * since_beat).sin();
            let chord: f32 = notes.iter().map(|frequency| (2.0 * core::f32::consts::PI * frequency * time).sin()).sum::<f32>() * 0.12;
            let sample = 0.6 * kick + chord;
            dj.process([sample, sample]);
        }
        dj
    }

    #[test]
    fn finds_the_tempo_of_a_kick() {
        for bpm in [96.0, 124.0, 150.0] {
            let dj = run(10.0, bpm, &[]);
            assert!((dj.bpm - bpm).abs() < 1.5, "{bpm} attendu, {} mesuré", dj.bpm);
        }
    }

    #[test]
    fn finds_c_major_and_a_minor() {
        // Do majeur : do, mi, sol sur deux octaves.
        let dj = run(12.0, 120.0, &[261.63, 329.63, 392.0, 130.81, 523.25]);
        assert_eq!(dj.key, 0.0, "do majeur attendu");
        // La mineur : la, do, mi.
        let dj = run(12.0, 120.0, &[220.0, 261.63, 329.63, 110.0, 440.0]);
        assert_eq!(dj.key, 21.0, "la mineur attendu");
    }
}
