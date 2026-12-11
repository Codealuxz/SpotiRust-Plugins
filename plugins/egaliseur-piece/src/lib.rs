use spotirust_plugin::prelude::*;

/// Dix bandes en cloche. Le réglage « test » remplace la musique par un bruit rose filtré sur une bande,
/// passé par la correction : on entend ce que la pièce fait de cette bande, et ce que la correction y change.
const FREQUENCIES: [f32; 10] = [31.0, 63.0, 125.0, 250.0, 500.0, 1_000.0, 2_000.0, 4_000.0, 8_000.0, 16_000.0];
const IDS: [&str; 10] = ["g31", "g63", "g125", "g250", "g500", "g1k", "g2k", "g4k", "g8k", "g16k"];
const NAMES: [&str; 10] = ["31 Hz", "63 Hz", "125 Hz", "250 Hz", "500 Hz", "1 kHz", "2 kHz", "4 kHz", "8 kHz", "16 kHz"];
const TEST_OPTIONS: [&str; 11] = ["Musique", "31 Hz", "63 Hz", "125 Hz", "250 Hz", "500 Hz", "1 kHz", "2 kHz", "4 kHz", "8 kHz", "16 kHz"];
const BAND_Q: f32 = 1.1;
const TEST_Q: f32 = 2.5;
const TEST_LEVEL_DB: f32 = -14.0;

struct RoomEq {
    sample_rate: f32,
    gains: [f32; 10],
    filters: [[Biquad; 2]; 10],
    test: usize,
    test_filter: Biquad,
    pink: [f32; 3],
    noise: u32,
    trim: Smoothed,
    test_level: Smoothed,
}

impl Default for RoomEq {
    fn default() -> Self {
        Self {
            sample_rate: 0.0,
            gains: [0.0; 10],
            filters: Default::default(),
            test: 0,
            test_filter: Biquad::default(),
            pink: [0.0; 3],
            noise: 0x9E37_79B9,
            trim: Smoothed::default(),
            test_level: Smoothed::default(),
        }
    }
}

impl RoomEq {
    fn update(&mut self, band: usize) {
        if self.sample_rate <= 0.0 {
            return;
        }
        for filter in &mut self.filters[band] {
            filter.set(FilterShape::Peak { gain_db: self.gains[band] }, self.sample_rate, FREQUENCIES[band], BAND_Q);
        }
        // Les bandes relevées feraient saturer : le volume général baisse d'autant.
        let boost = self.gains.iter().copied().fold(0.0_f32, f32::max);
        self.trim.set(db_to_gain(-boost));
    }

    fn update_test(&mut self) {
        if self.test > 0 && self.sample_rate > 0.0 {
            self.test_filter.set(FilterShape::BandPass, self.sample_rate, FREQUENCIES[self.test - 1], TEST_Q);
        }
        self.test_level.set(if self.test > 0 { 1.0 } else { 0.0 });
    }

    fn pink_noise(&mut self) -> f32 {
        self.noise ^= self.noise << 13;
        self.noise ^= self.noise >> 17;
        self.noise ^= self.noise << 5;
        let white = self.noise as f32 / u32::MAX as f32 * 2.0 - 1.0;
        self.pink[0] = 0.99765 * self.pink[0] + white * 0.099_046;
        self.pink[1] = 0.963 * self.pink[1] + white * 0.296_516_4;
        self.pink[2] = 0.57 * self.pink[2] + white * 1.052_691_3;
        (self.pink[0] + self.pink[1] + self.pink[2] + white * 0.1848) * 0.25
    }
}

impl Effect for RoomEq {
    fn params() -> Vec<Param> {
        let mut params: Vec<Param> = (0..10).map(|band| Param::new(IDS[band], NAMES[band]).range(-12.0, 12.0).default(0.0).step(0.5).unit("dB")).collect();
        params.push(Param::choice("test", "Son de test", &TEST_OPTIONS).hint("Remplace la musique par un son sur une seule bande"));
        params
    }

    fn prepare(&mut self, sample_rate: f32) {
        self.sample_rate = sample_rate;
        self.trim.prepare(sample_rate, 0.08);
        self.test_level.prepare(sample_rate, 0.04);
        for band in 0..10 {
            self.update(band);
        }
        self.update_test();
    }

    fn set(&mut self, id: &str, value: f32) {
        if id == "test" {
            self.test = (value.round().max(0.0) as usize).min(10);
            self.update_test();
        } else if let Some(band) = IDS.iter().position(|known| *known == id) {
            self.gains[band] = value;
            self.update(band);
        }
    }

    fn reset(&mut self) {
        for pair in &mut self.filters {
            for filter in pair {
                filter.reset();
            }
        }
        self.test_filter.reset();
    }

    fn process(&mut self, frame: [f32; 2]) -> [f32; 2] {
        let test = self.test_level.next();
        let tone = if test > 0.0 {
            let noise = self.pink_noise();
            self.test_filter.process(noise) * db_to_gain(TEST_LEVEL_DB) * 4.0
        } else {
            0.0
        };
        let trim = self.trim.next();
        let mut out = [0.0; 2];
        for channel in 0..2 {
            let mut sample = mix(frame[channel], tone, test);
            for band in 0..10 {
                sample = self.filters[band][channel].process(sample);
            }
            out[channel] = sample * trim;
        }
        out
    }
}

export_effect!(RoomEq);
