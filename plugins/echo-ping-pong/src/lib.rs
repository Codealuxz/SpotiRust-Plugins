use spotirust_plugin::prelude::*;

/// Le retour de chaque canal nourrit l'autre : l'écho rebondit d'une oreille à l'autre.
#[derive(Default)]
struct PingPong {
    sample_rate: f32,
    lines: [DelayLine; 2],
    tone: [OnePole; 2],
    time: Smoothed,
    feedback: f32,
    mix: Smoothed,
    damping: f32,
}

const MAX_SECONDS: f32 = 1.5;

impl Effect for PingPong {
    fn params() -> Vec<Param> {
        vec![
            Param::new("time", "Délai").range(60.0, 1200.0).default(340.0).step(1.0).unit("ms"),
            Param::new("feedback", "Retour").range(0.0, 0.9).default(0.45),
            Param::new("damping", "Assombrissement").range(800.0, 16_000.0).default(4_500.0).unit("Hz").log().hint("Les échos perdent leurs aigus, comme dans une vraie pièce"),
            Param::new("mix", "Mélange").default(0.35),
        ]
    }

    fn prepare(&mut self, sample_rate: f32) {
        self.sample_rate = sample_rate;
        for line in &mut self.lines {
            line.prepare(sample_rate, MAX_SECONDS);
        }
        for tone in &mut self.tone {
            tone.set(sample_rate, self.damping.max(800.0));
        }
        self.time.prepare(sample_rate, 0.15);
        self.mix.prepare(sample_rate, 0.05);
    }

    fn set(&mut self, id: &str, value: f32) {
        match id {
            "time" => self.time.set(value / 1000.0),
            "feedback" => self.feedback = value,
            "damping" => {
                self.damping = value;
                if self.sample_rate > 0.0 {
                    for tone in &mut self.tone {
                        tone.set(self.sample_rate, value);
                    }
                }
            }
            "mix" => self.mix.set(value),
            _ => {}
        }
    }

    fn reset(&mut self) {
        for line in &mut self.lines {
            line.clear();
        }
        for tone in &mut self.tone {
            tone.reset();
        }
    }

    fn process(&mut self, [left, right]: [f32; 2]) -> [f32; 2] {
        let delay = self.time.next() * self.sample_rate;
        let amount = self.mix.next();
        let echo_left = self.lines[0].read(delay);
        let echo_right = self.lines[1].read(delay);
        let mono = 0.5 * (left + right);
        let back_left = self.tone[0].lowpass(echo_right * self.feedback);
        let back_right = self.tone[1].lowpass(echo_left * self.feedback);
        self.lines[0].push(mono + back_left);
        self.lines[1].push(back_right);
        [mix(left, left + echo_left, amount), mix(right, right + echo_right, amount)]
    }
}

export_effect!(PingPong);
