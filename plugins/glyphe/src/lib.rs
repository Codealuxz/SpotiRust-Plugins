use spotirust_plugin::prelude::*;

/// N'altère pas le son : publie 64 bandes (0 à 1), le niveau efficace et un compteur qui dit si du son arrive.
/// L'analyse ne tourne que si l'onglet est ouvert : le script pilote le réglage `listen`.
const BANDS: usize = 64;
const FFT_SIZE: usize = 2048;
const HOP: usize = 1024;
const LOW_HZ: f32 = 32.0;
const HIGH_HZ: f32 = 16_000.0;
const FLOOR_DB: f32 = -96.0;
const RANGE_DB: f32 = 66.0;
/// Compense la pente naturelle de la musique, sinon les aigus restent éteints.
const TILT_DB_PER_OCTAVE: f32 = 3.0;
const TICK_WRAP: u32 = 1 << 16;

struct Glyphe {
    listening: bool,
    spectrum: Spectrum,
    ranges: [(usize, usize); BANDS],
    tilt: [f32; BANDS],
    levels: [f32; BANDS],
    power: f32,
    previous_power: f32,
    rms: f32,
    tick: u32,
}

impl Default for Glyphe {
    fn default() -> Self {
        Self { listening: false, spectrum: Spectrum::new(FFT_SIZE, HOP), ranges: [(1, 2); BANDS], tilt: [0.0; BANDS], levels: [0.0; BANDS], power: 0.0, previous_power: 0.0, rms: 0.0, tick: 0 }
    }
}

impl Glyphe {
    fn map_bands(&mut self, sample_rate: f32) {
        let bin_hz = sample_rate / FFT_SIZE as f32;
        let last = FFT_SIZE / 2 - 1;
        let edge = |band: usize| LOW_HZ * (HIGH_HZ / LOW_HZ).powf(band as f32 / BANDS as f32);
        let mut previous_end = 1;
        for band in 0..BANDS {
            let (low, high) = (edge(band), edge(band + 1));
            let start = ((low / bin_hz) as usize).max(previous_end).min(last);
            let end = ((high / bin_hz).ceil() as usize).clamp(start + 1, last + 1);
            self.ranges[band] = (start, end);
            self.tilt[band] = TILT_DB_PER_OCTAVE * ((low * high).sqrt() / 1000.0).log2();
            previous_end = previous_end.max(end - 1);
        }
    }

    fn analyse(&mut self) {
        let magnitudes = self.spectrum.magnitudes();
        for band in 0..BANDS {
            let (start, end) = self.ranges[band];
            let decibels = magnitudes[start..end].iter().map(|value| 20.0 * (value + 1e-8).log10()).sum::<f32>() / (end - start) as f32;
            self.levels[band] = ((decibels + self.tilt[band] - FLOOR_DB) / RANGE_DB).clamp(0.0, 1.0);
        }
        self.rms = ((self.power + self.previous_power) / FFT_SIZE as f32).sqrt();
        self.previous_power = self.power;
        self.power = 0.0;
        self.tick = (self.tick + 1) % TICK_WRAP;
    }
}

impl Effect for Glyphe {
    fn params() -> Vec<Param> {
        vec![Param::toggle("listen", "Écoute").hint("S'allume toute seule quand l'onglet Glyphe est ouvert")]
    }

    fn outputs() -> Vec<Output> {
        let mut outputs = Output::series("band", "Bande", BANDS);
        outputs.push(Output::new("rms", "Niveau"));
        outputs.push(Output::new("tick", "Mesures"));
        outputs
    }

    fn prepare(&mut self, sample_rate: f32) {
        self.map_bands(sample_rate);
    }

    fn set(&mut self, id: &str, value: f32) {
        if id == "listen" {
            self.listening = value >= 0.5;
        }
    }

    fn process_block(&mut self, frames: &mut [[f32; 2]]) {
        if self.listening {
            for frame in frames.iter() {
                self.process(*frame);
            }
        }
    }

    fn reset(&mut self) {
        self.spectrum.clear();
        self.levels = [0.0; BANDS];
        self.power = 0.0;
        self.previous_power = 0.0;
        self.rms = 0.0;
    }

    fn process(&mut self, frame: [f32; 2]) -> [f32; 2] {
        let mono = 0.5 * (frame[0] + frame[1]);
        self.power += mono * mono;
        if self.spectrum.push(mono) {
            self.analyse();
        }
        frame
    }

    fn publish(&mut self, values: &mut [f32]) {
        values[..BANDS].copy_from_slice(&self.levels);
        values[BANDS] = self.rms;
        values[BANDS + 1] = self.tick as f32;
    }
}

export_effect!(Glyphe);

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f32 = 44_100.0;

    fn play(effect: &mut Glyphe, hz: f32, amplitude: f32) -> Vec<f32> {
        for index in 0..FFT_SIZE * 2 {
            let sample = amplitude * (2.0 * core::f32::consts::PI * hz * index as f32 / RATE).sin();
            assert_eq!(effect.process([sample, sample]), [sample, sample]);
        }
        let mut values = vec![0.0; Glyphe::outputs().len()];
        effect.publish(&mut values);
        values
    }

    fn loudest(values: &[f32]) -> usize {
        (0..BANDS).max_by(|a, b| values[*a].total_cmp(&values[*b])).unwrap()
    }

    #[test]
    fn a_tone_lights_its_own_band() {
        let mut effect = Glyphe::default();
        effect.prepare(RATE);
        for hz in [200.0_f32, 1_000.0, 6_000.0] {
            let expected = (hz / LOW_HZ).ln() / (HIGH_HZ / LOW_HZ).ln() * BANDS as f32;
            let values = play(&mut effect, hz, 0.02);
            assert!((loudest(&values) as f32 - expected).abs() <= 2.0, "{hz} Hz : bande {} au lieu de {expected}", loudest(&values));
        }
    }

    #[test]
    fn nothing_is_measured_while_the_tab_is_closed() {
        let mut effect = Glyphe::default();
        effect.prepare(RATE);
        let mut block = [[0.5; 2]; 256];
        for _ in 0..16 {
            effect.process_block(&mut block);
        }
        assert_eq!(effect.tick, 0);
        effect.set("listen", 1.0);
        for _ in 0..16 {
            effect.process_block(&mut block);
        }
        assert_eq!(effect.tick, 4);
        assert_eq!(block, [[0.5; 2]; 256]);
    }

    #[test]
    fn level_and_tick_follow_the_sound() {
        let mut effect = Glyphe::default();
        effect.prepare(RATE);
        let values = play(&mut effect, 1_000.0, 0.5);
        assert!((values[BANDS] - 0.5 / 2.0_f32.sqrt()).abs() < 0.01);
        assert_eq!(values[BANDS + 1], 4.0);
        let silent = play(&mut effect, 1_000.0, 0.0);
        assert!(silent[..=BANDS].iter().all(|value| *value == 0.0));
    }
}
