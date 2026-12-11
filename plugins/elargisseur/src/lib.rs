use spotirust_plugin::prelude::*;

/// Travaille en centre/côtés : seuls les côtés au-dessus de la coupure sont élargis, les basses restent en mono.
#[derive(Default)]
struct Widener {
    sample_rate: f32,
    width: Smoothed,
    cutoff: f32,
    split: OnePole,
}

impl Effect for Widener {
    fn params() -> Vec<Param> {
        vec![
            Param::new("width", "Largeur").range(0.0, 2.5).default(1.5).hint("1 : son d'origine, 0 : mono"),
            Param::new("cutoff", "Basses en mono sous").range(40.0, 400.0).default(140.0).unit("Hz").log(),
        ]
    }

    fn prepare(&mut self, sample_rate: f32) {
        self.sample_rate = sample_rate;
        self.width.prepare(sample_rate, 0.05);
        self.split.set(sample_rate, self.cutoff.max(40.0));
    }

    fn set(&mut self, id: &str, value: f32) {
        match id {
            "width" => self.width.set(value),
            "cutoff" => {
                self.cutoff = value;
                if self.sample_rate > 0.0 {
                    self.split.set(self.sample_rate, value);
                }
            }
            _ => {}
        }
    }

    fn reset(&mut self) {
        self.split.reset();
    }

    fn process(&mut self, frame: [f32; 2]) -> [f32; 2] {
        let [mid, side] = to_mid_side(frame);
        let low_side = self.split.lowpass(side);
        let high_side = side - low_side;
        let width = self.width.next();
        let [left, right] = from_mid_side([mid, high_side * width]);
        let level = 1.0 / (1.0 + 0.25 * (width - 1.0).max(0.0));
        [left * level, right * level]
    }
}

export_effect!(Widener);
