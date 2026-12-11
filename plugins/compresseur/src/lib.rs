use spotirust_plugin::prelude::*;

/// Compresseur à pic, genou doux, gain de rattrapage automatique.
#[derive(Default)]
struct Compressor {
    sample_rate: f32,
    follower: Envelope,
    threshold: f32,
    ratio: f32,
    attack: f32,
    release: f32,
    makeup: Smoothed,
}

const KNEE_DB: f32 = 6.0;

impl Compressor {
    fn timing(&mut self) {
        if self.sample_rate > 0.0 {
            self.follower.set(self.sample_rate, self.attack / 1000.0, self.release / 1000.0);
        }
    }

    fn reduction(&self, level_db: f32) -> f32 {
        let over = level_db - self.threshold;
        let slope = 1.0 - 1.0 / self.ratio.max(1.0);
        if over <= -KNEE_DB / 2.0 {
            0.0
        } else if over >= KNEE_DB / 2.0 {
            over * slope
        } else {
            slope * (over + KNEE_DB / 2.0).powi(2) / (2.0 * KNEE_DB)
        }
    }
}

impl Effect for Compressor {
    fn params() -> Vec<Param> {
        vec![
            Param::new("threshold", "Seuil").range(-40.0, 0.0).default(-18.0).unit("dB"),
            Param::new("ratio", "Taux").range(1.0, 12.0).default(3.0).step(0.1).unit(": 1"),
            Param::new("attack", "Attaque").range(0.5, 80.0).default(8.0).unit("ms").log(),
            Param::new("release", "Relâchement").range(30.0, 800.0).default(180.0).unit("ms").log(),
            Param::toggle("auto", "Rattrapage automatique").default(1.0),
        ]
    }

    fn prepare(&mut self, sample_rate: f32) {
        self.sample_rate = sample_rate;
        self.makeup.prepare(sample_rate, 0.1);
        self.timing();
    }

    fn set(&mut self, id: &str, value: f32) {
        match id {
            "threshold" => self.threshold = value,
            "ratio" => self.ratio = value,
            "attack" => {
                self.attack = value;
                self.timing();
            }
            "release" => {
                self.release = value;
                self.timing();
            }
            "auto" => self.makeup.set(value),
            _ => {}
        }
    }

    fn process(&mut self, [left, right]: [f32; 2]) -> [f32; 2] {
        let level = self.follower.next(left.abs().max(right.abs()));
        let reduction = self.reduction(gain_to_db(level));
        let makeup_db = self.makeup.next() * self.reduction(-6.0) * 0.6;
        let gain = db_to_gain(makeup_db - reduction);
        [soft_clip(left * gain), soft_clip(right * gain)]
    }
}

export_effect!(Compressor);
