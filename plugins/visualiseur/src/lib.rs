use spotirust_plugin::prelude::*;

/// N'altère pas le son : mesure le spectre et le publie en bandes logarithmiques, de 0 (silence) à 1.
const BANDS: usize = 32;
const FFT_SIZE: usize = 4096;
const HOP: usize = 2048;
const LOW_HZ: f32 = 40.0;
const HIGH_HZ: f32 = 16_000.0;
const FLOOR_DB: f32 = -66.0;

struct Visualiser {
    sample_rate: f32,
    spectrum: Spectrum,
    ranges: [(usize, usize); BANDS],
    levels: [f32; BANDS],
    loudness: f32,
    fall: f32,
}

impl Default for Visualiser {
    fn default() -> Self {
        Self { sample_rate: 0.0, spectrum: Spectrum::new(FFT_SIZE, HOP), ranges: [(1, 2); BANDS], levels: [0.0; BANDS], loudness: 0.0, fall: 0.85 }
    }
}

impl Visualiser {
    fn map_bands(&mut self) {
        let bin_hz = self.sample_rate / FFT_SIZE as f32;
        let last = FFT_SIZE / 2 - 1;
        for band in 0..BANDS {
            let edge = |position: f32| LOW_HZ * (HIGH_HZ / LOW_HZ).powf(position / BANDS as f32);
            let start = ((edge(band as f32) / bin_hz) as usize).clamp(1, last);
            let end = ((edge(band as f32 + 1.0) / bin_hz).ceil() as usize).clamp(start + 1, last + 1);
            self.ranges[band] = (start, end);
        }
    }

    fn analyse(&mut self) {
        let magnitudes = self.spectrum.magnitudes();
        let mut total = 0.0;
        for band in 0..BANDS {
            let (start, end) = self.ranges[band];
            let peak = magnitudes[start..end].iter().copied().fold(0.0_f32, f32::max);
            let level = ((gain_to_db(peak) - FLOOR_DB) / -FLOOR_DB).clamp(0.0, 1.0);
            // Monte d'un coup, redescend en douceur : les barres ne clignotent pas.
            self.levels[band] = level.max(self.levels[band] * self.fall);
            total += self.levels[band];
        }
        self.loudness = total / BANDS as f32;
    }
}

impl Effect for Visualiser {
    fn params() -> Vec<Param> {
        vec![Param::new("fall", "Retombée").range(0.5, 0.97).default(0.85).hint("Plus haut : les barres redescendent lentement")]
    }

    fn outputs() -> Vec<Output> {
        let mut outputs = Output::series("band", "Bande", BANDS);
        outputs.push(Output::new("level", "Niveau"));
        outputs
    }

    fn prepare(&mut self, sample_rate: f32) {
        self.sample_rate = sample_rate;
        self.map_bands();
    }

    fn set(&mut self, id: &str, value: f32) {
        if id == "fall" {
            self.fall = value;
        }
    }

    fn reset(&mut self) {
        self.spectrum.clear();
        self.levels = [0.0; BANDS];
    }

    fn process(&mut self, frame: [f32; 2]) -> [f32; 2] {
        if self.spectrum.push(0.5 * (frame[0] + frame[1])) {
            self.analyse();
        }
        frame
    }

    fn publish(&mut self, values: &mut [f32]) {
        values[..BANDS].copy_from_slice(&self.levels);
        values[BANDS] = self.loudness;
    }
}

export_effect!(Visualiser);
