use spotirust_plugin::prelude::*;

/// Deux voix retardées de quelques millisecondes, modulées par des oscillateurs décalés à gauche et à droite.
#[derive(Default)]
struct Chorus {
    sample_rate: f32,
    lines: [DelayLine; 2],
    lfo: Lfo,
    depth: Smoothed,
    mix: Smoothed,
    rate: f32,
}

const BASE_MS: f32 = 12.0;
const DEPTH_MS: f32 = 6.0;

impl Effect for Chorus {
    fn params() -> Vec<Param> {
        vec![
            Param::new("rate", "Vitesse").range(0.05, 4.0).default(0.8).unit("Hz").log(),
            Param::new("depth", "Profondeur").default(0.5),
            Param::new("mix", "Mélange").default(0.5),
        ]
    }

    fn prepare(&mut self, sample_rate: f32) {
        self.sample_rate = sample_rate;
        for line in &mut self.lines {
            line.prepare(sample_rate, (BASE_MS + DEPTH_MS) / 1000.0 + 0.01);
        }
        self.lfo.set(sample_rate, self.rate);
        self.depth.prepare(sample_rate, 0.05);
        self.mix.prepare(sample_rate, 0.05);
    }

    fn set(&mut self, id: &str, value: f32) {
        match id {
            "rate" => {
                self.rate = value;
                if self.sample_rate > 0.0 {
                    self.lfo.set(self.sample_rate, value);
                }
            }
            "depth" => self.depth.set(value),
            "mix" => self.mix.set(value),
            _ => {}
        }
    }

    fn reset(&mut self) {
        for line in &mut self.lines {
            line.clear();
        }
    }

    fn process(&mut self, frame: [f32; 2]) -> [f32; 2] {
        let depth = self.depth.next();
        let amount = self.mix.next();
        let offsets = [self.lfo.at(0.0), self.lfo.at(0.25)];
        self.lfo.next();
        let mut out = frame;
        for channel in 0..2 {
            let delay_ms = BASE_MS + DEPTH_MS * depth * (0.5 + 0.5 * offsets[channel]);
            let wet = self.lines[channel].read(delay_ms * self.sample_rate / 1000.0);
            self.lines[channel].push(frame[channel]);
            out[channel] = mix(frame[channel], 0.5 * (frame[channel] + wet), amount);
        }
        out
    }
}

export_effect!(Chorus);
