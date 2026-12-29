use spotirust_plugin::prelude::*;

/// Réduit la musique à une mélodie et, dessous, une seconde note : SpotiRust lit les sorties et commande le moteur.
/// Deux notes et pas plus : la force du moteur se partage entre elles (constat de NoSpeaker).
const FFT_SIZE: usize = 2048;
const HOP: usize = 512;
const LOW_HZ: f32 = 85.0;
/// La mélodie se cherche ici ; plus bas c'est la basse, plus haut des harmoniques et des cymbales.
const MELODY_LOW_HZ: f32 = 165.0;
const HIGH_HZ: f32 = 1_600.0;
const HARMONICS_HZ: f32 = 5_000.0;
/// Là où le moteur sonne juste et net. Deux octaves : une mélodie y tient sans être repliée au milieu d'une phrase.
const PLAYED_LOW_HZ: f32 = 440.0;
const PLAYED_HIGH_HZ: f32 = 1_760.0;
const KICK_HZ: f32 = 150.0;
const KICK_JUMP: f32 = 0.5;
/// Une note déjà jouée garde l'avantage : la mélodie ne saute pas d'une harmonique à l'autre.
const LOYALTY: f32 = 1.6;
const SAME_NOTE: f32 = 0.03;
const APART: f32 = 1.22;
/// Une nouvelle note doit tenir trois mesures (32 ms) : un coup de cymbale ou un bruit n'en fait pas une.
const CONFIRM: u32 = 3;
/// Une note perdue reste tenue un instant, puis s'éteint.
const FORGET: u32 = 12;
/// La seconde note accompagne : à force égale, les deux battent l'une contre l'autre et le moteur grésille.
const SECOND_SHARE: f32 = 0.3;
const PEAKS: usize = 24;
const REFERENCE_SECONDS: f32 = 5.0;
const RELEASE_SECONDS: f32 = 0.06;
const SILENCE: f32 = 0.0015;
const TICK_WRAP: u32 = 1 << 16;

fn close(a: f32, b: f32) -> bool {
    (a / b - 1.0).abs() < SAME_NOTE
}

/// Une note suivie dans le temps : elle change quand la suivante est sûre, et glisse sinon.
#[derive(Clone, Copy)]
struct Voice {
    heard: f32,
    octave: f32,
    candidate: f32,
    seen: u32,
    missing: u32,
}

impl Voice {
    const SILENT: Self = Self { heard: 0.0, octave: 1.0, candidate: 0.0, seen: 0, missing: 0 };

    fn sounding(&self) -> bool {
        self.heard > 0.0
    }

    fn played(&self) -> f32 {
        self.heard * self.octave
    }

    fn follow(&mut self, found: Option<f32>) {
        if let Some(hz) = found {
            if self.sounding() && close(hz, self.heard) {
                self.heard += 0.4 * (hz - self.heard);
                self.seen = 0;
                self.missing = 0;
                return;
            }
            self.seen = if self.seen > 0 && close(hz, self.candidate) { self.seen + 1 } else { 1 };
            self.candidate = hz;
            if self.seen >= CONFIRM {
                self.octave = self.fold(hz);
                self.heard = hz;
                self.seen = 0;
                self.missing = 0;
                return;
            }
        } else {
            self.seen = 0;
        }
        self.missing += 1;
        if self.missing > FORGET {
            *self = Self { candidate: self.candidate, seen: self.seen, octave: self.octave, ..Self::SILENT };
        }
    }

    /// L'octave où la note est nette, la plus proche de la précédente : une mélodie garde ainsi son dessin.
    fn fold(&self, hz: f32) -> f32 {
        let mut octave = 1.0;
        while hz * octave < PLAYED_LOW_HZ {
            octave *= 2.0;
        }
        while hz * octave >= PLAYED_HIGH_HZ {
            octave *= 0.5;
        }
        let before = if self.sounding() { self.played() } else { 880.0 };
        let above = hz * octave * 2.0;
        let far = |played: f32| (played / before).ln().abs();
        if above < PLAYED_HIGH_HZ && far(above) < far(hz * octave) { octave * 2.0 } else { octave }
    }
}

struct Trackpad {
    on: bool,
    drums: bool,
    strength: f32,
    speakers: Smoothed,
    speakers_wanted: f32,
    rate: f32,
    spectrum: Spectrum,
    peaks: Vec<(f32, f32)>,
    melody: Voice,
    support: Voice,
    level: f32,
    reference: f32,
    low: f32,
    low_reference: f32,
    kick: f32,
    power: f32,
    tick: u32,
}

impl Default for Trackpad {
    fn default() -> Self {
        Self {
            on: false,
            drums: true,
            strength: 0.7,
            speakers: Smoothed::new(1.0),
            speakers_wanted: 0.0,
            rate: 48_000.0,
            spectrum: Spectrum::new(FFT_SIZE, HOP),
            peaks: Vec::with_capacity(FFT_SIZE / 2),
            melody: Voice::SILENT,
            support: Voice::SILENT,
            level: 0.0,
            reference: 0.0,
            low: 0.0,
            low_reference: 0.0,
            kick: 0.0,
            power: 0.0,
            tick: 0,
        }
    }
}

/// Penche vers la voix et la mélodie : la basse domine le spectre.
fn weight(hz: f32) -> f32 {
    if hz < 500.0 { (hz / 500.0).powf(0.8) } else if hz < 1_000.0 { 1.0 } else { 1_000.0 / hz }
}

impl Trackpad {
    fn silence(&mut self) {
        self.melody = Voice::SILENT;
        self.support = Voice::SILENT;
        self.level = 0.0;
        self.reference = 0.0;
        self.low = 0.0;
        self.low_reference = 0.0;
        self.kick = 0.0;
        self.power = 0.0;
    }

    fn aim_speakers(&mut self) {
        self.speakers.set(if self.on { self.speakers_wanted } else { 1.0 });
    }

    fn analyse(&mut self) {
        let step = HOP as f32 / self.rate;
        let fade = (-step / REFERENCE_SECONDS).exp();
        let rms = (self.power / HOP as f32).sqrt();
        self.power = 0.0;
        self.tick = (self.tick + 1) % TICK_WRAP;
        self.reference = rms.max(self.reference * fade);

        let magnitudes = self.spectrum.magnitudes();
        let bin_hz = self.rate / FFT_SIZE as f32;
        let last = ((HARMONICS_HZ / bin_hz) as usize).min(magnitudes.len() - 2);
        let low = magnitudes[1..=((KICK_HZ / bin_hz) as usize).max(1)].iter().copied().fold(0.0, f32::max);
        self.low_reference = low.max(self.low_reference * fade);
        // Une grosse caisse : le grave bondit d'un coup. Elle s'éteint en quelques dizaines de millisecondes.
        let jump = (low - self.low) / self.low_reference.max(1e-6);
        self.low = low;
        self.kick = if jump > KICK_JUMP { jump.min(1.0) } else { self.kick * (-step / 0.03).exp() };

        self.peaks.clear();
        for bin in ((LOW_HZ / bin_hz) as usize).max(1)..=last {
            let (before, here, after) = (magnitudes[bin - 1], magnitudes[bin], magnitudes[bin + 1]);
            if here <= before || here < after || here < 1e-5 {
                continue;
            }
            // Sommet entre deux cases : la note est juste à quelques cents près.
            let curve = before - 2.0 * here + after;
            let shift = if curve.abs() > 1e-9 { (0.5 * (before - after) / curve).clamp(-0.5, 0.5) } else { 0.0 };
            self.peaks.push(((bin as f32 + shift) * bin_hz, here));
        }
        self.peaks.sort_unstable_by(|a, b| b.1.total_cmp(&a.1));
        self.peaks.truncate(PEAKS);

        let main = self.strongest(&self.melody, |_| true);
        self.melody.follow(main.map(|(hz, _)| hz));
        let around = self.melody.heard;
        let second = self.strongest(&self.support, |hz| {
            if around <= 0.0 {
                return false;
            }
            // Ni la mélodie, ni ses harmoniques, ni une note trop proche : elles se brouilleraient.
            let ratio = if hz > around { hz / around } else { around / hz };
            ratio > APART && (ratio - ratio.round()).abs() > 0.06
        });
        let second = second.filter(|(_, score)| main.is_some_and(|(_, best)| *score > best * 0.25));
        self.support.follow(second.map(|(hz, _)| hz));

        let quiet = rms < SILENCE || rms < self.reference * 0.03 || !self.melody.sounding();
        let wanted = if quiet { 0.0 } else { (rms / self.reference).sqrt() };
        self.level = if wanted > self.level { self.level + 0.6 * (wanted - self.level) } else { wanted + (self.level - wanted) * (-step / RELEASE_SECONDS).exp() };
    }

    /// La note la mieux portée par ses harmoniques : une vraie note en a, un bruit non.
    fn strongest(&self, voice: &Voice, keep: impl Fn(f32) -> bool) -> Option<(f32, f32)> {
        let floor = if self.peaks.iter().any(|(hz, _)| (MELODY_LOW_HZ..HIGH_HZ).contains(hz)) { MELODY_LOW_HZ } else { LOW_HZ };
        self.peaks
            .iter()
            .filter(|(hz, _)| (floor..HIGH_HZ).contains(hz) && keep(*hz))
            .map(|(hz, magnitude)| {
                let harmonics: f32 = (2..=4).map(|rank| self.peaks.iter().filter(|(other, _)| close(*other, hz * rank as f32)).map(|(_, above)| above.min(*magnitude) * 0.5 / (rank - 1) as f32).fold(0.0, f32::max)).sum();
                let loyal = if voice.sounding() && close(*hz, voice.heard) { LOYALTY } else { 1.0 };
                (*hz, (magnitude + harmonics) * weight(*hz) * loyal)
            })
            .max_by(|a, b| a.1.total_cmp(&b.1))
    }

    /// Ce que le trackpad doit jouer maintenant. La grosse caisse plonge dans le grave à la place de la seconde note.
    fn voice(&self) -> [f32; 5] {
        let level = if self.on { self.level * self.strength } else { 0.0 };
        let main = if self.melody.sounding() { self.melody.played() } else { PLAYED_LOW_HZ };
        if self.drums && self.kick > 0.25 {
            let share = 0.55 * self.kick;
            return [main, 1.0 - share, 140.0 + 260.0 * self.kick, share, level];
        }
        if self.support.sounding() {
            return [main, 1.0 - SECOND_SHARE, self.support.played(), SECOND_SHARE, level];
        }
        [main, 1.0, main, 0.0, level]
    }
}

impl Effect for Trackpad {
    fn params() -> Vec<Param> {
        vec![
            Param::toggle("on", "Jouer par le trackpad"),
            Param::new("speakers", "Volume des haut-parleurs").default(0.0).hint("0 : seul le trackpad joue"),
            Param::new("strength", "Force du trackpad").range(0.2, 1.0).default(0.7).hint("Au-delà de 70 %, le moteur grésille"),
            Param::toggle("drums", "Batterie").default(1.0).hint("Les grosses caisses frappent par-dessus la mélodie"),
        ]
    }

    fn outputs() -> Vec<Output> {
        vec![
            Output::new("hz1", "Note principale"),
            Output::new("amp1", "Part de la note principale"),
            Output::new("hz2", "Seconde note"),
            Output::new("amp2", "Part de la seconde note"),
            Output::new("level", "Niveau"),
            Output::new("tick", "Mesures"),
        ]
    }

    fn prepare(&mut self, sample_rate: f32) {
        self.rate = sample_rate;
        self.speakers.prepare(sample_rate, 0.03);
    }

    fn set(&mut self, id: &str, value: f32) {
        match id {
            "on" => {
                self.on = value >= 0.5;
                self.aim_speakers();
            }
            "speakers" => {
                self.speakers_wanted = value;
                self.aim_speakers();
            }
            "strength" => self.strength = value,
            "drums" => self.drums = value >= 0.5,
            _ => {}
        }
    }

    fn reset(&mut self) {
        self.spectrum.clear();
        self.silence();
    }

    fn process(&mut self, [left, right]: [f32; 2]) -> [f32; 2] {
        if self.on {
            let mono = 0.5 * (left + right);
            self.power += mono * mono;
            if self.spectrum.push(mono) {
                self.analyse();
            }
        }
        let gain = self.speakers.next();
        [left * gain, right * gain]
    }

    fn publish(&mut self, values: &mut [f32]) {
        values[..5].copy_from_slice(&self.voice());
        values[5] = self.tick as f32;
    }
}

export_effect!(Trackpad);

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f32 = 48_000.0;

    fn effect() -> Trackpad {
        let mut effect = Trackpad::default();
        effect.prepare(RATE);
        effect.set("speakers", 0.0);
        effect.set("on", 1.0);
        effect
    }

    fn play(effect: &mut Trackpad, seconds: f32, sound: impl Fn(f32) -> f32) -> [f32; 6] {
        for index in 0..(seconds * RATE) as usize {
            let sample = sound(index as f32 / RATE);
            effect.process([sample, sample]);
        }
        let mut values = [0.0; 6];
        effect.publish(&mut values);
        values
    }

    fn sine(hz: f32, time: f32) -> f32 {
        (2.0 * core::f32::consts::PI * hz * time).sin()
    }

    #[test]
    fn a_note_is_heard_in_tune() {
        for hz in [110.0, 220.0, 440.0, 987.8, 1_480.0] {
            let values = play(&mut effect(), 0.5, |time| 0.3 * sine(hz, time));
            let octaves = (values[0] / hz).log2();
            assert!((octaves - octaves.round()).abs() < 0.02, "{hz} entendu {}", values[0]);
            assert!((PLAYED_LOW_HZ..PLAYED_HIGH_HZ).contains(&values[0]));
            assert!(values[4] > 0.6);
        }
    }

    #[test]
    fn a_second_note_stays_behind_the_melody() {
        let values = play(&mut effect(), 0.5, |time| 0.2 * sine(523.0, time) + 0.18 * sine(784.0, time));
        assert!(values[1] > values[3] && values[3] > 0.0, "{values:?}");
        assert!((values[1] + values[3] - 1.0).abs() < 1e-3);
        for note in [values[0], values[2]] {
            assert!([523.0, 784.0].iter().any(|hz: &f32| { let octaves = (note / hz).log2(); (octaves - octaves.round()).abs() < 0.02 }), "{values:?}");
        }
    }

    /// Une mélodie avec harmoniques, une basse, des cymbales et une grosse caisse : le trackpad doit suivre la mélodie.
    #[test]
    fn the_melody_is_followed_through_a_full_mix() {
        const NOTES: [f32; 8] = [330.0, 392.0, 440.0, 392.0, 523.25, 440.0, 330.0, 294.0];
        const NOTE_SECONDS: f32 = 0.35;
        let mut effect = effect();
        let mut noise = 1u32;
        let (mut right, mut total, mut changes, mut before) = (0, 0, 0, 0.0f32);
        for index in 0..(NOTE_SECONDS * 16.0 * RATE) as usize {
            let time = index as f32 / RATE;
            let place = time / NOTE_SECONDS;
            let (note, age) = (NOTES[place as usize % NOTES.len()], place.fract() * NOTE_SECONDS);
            let voice: f32 = (1..=5).map(|rank| sine(note * rank as f32, time) * 0.2 / rank as f32).sum();
            let bass = 0.2 * sine(110.0, time) + 0.08 * sine(220.0, time);
            noise = noise.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let hat = (noise as f32 / u32::MAX as f32 - 0.5) * 0.4 * (-(time % 0.175) / 0.03).exp();
            let kick = 0.5 * sine(55.0, time) * (-(time % 0.7) / 0.06).exp();
            let sample = voice + bass + hat + kick;
            effect.process([sample, sample]);
            if index % HOP == 0 && time > 0.5 {
                let mut values = [0.0; 6];
                effect.publish(&mut values);
                changes += usize::from((values[0] / before - 1.0).abs() > 0.03);
                before = values[0];
                if age > 0.09 {
                    let octaves = (values[0] / note).log2();
                    total += 1;
                    right += usize::from((octaves - octaves.round()).abs() < 0.03);
                }
            }
        }
        let share = right as f32 / total as f32;
        println!("mélodie juste {:.0} %, {changes} changements pour 15 notes", share * 100.0);
        assert!(share > 0.85, "{share}");
        assert!(changes < 26, "{changes}");
    }

    #[test]
    fn quiet_music_is_as_present_as_loud_music() {
        let loud = play(&mut effect(), 0.5, |time| 0.5 * sine(440.0, time))[4];
        let quiet = play(&mut effect(), 0.5, |time| 0.02 * sine(440.0, time))[4];
        assert!((loud - quiet).abs() < 0.05);
        assert_eq!(play(&mut effect(), 0.5, |_| 0.0)[4], 0.0);
    }

    #[test]
    fn speakers_are_muted_only_while_playing() {
        let mut effect = effect();
        play(&mut effect, 0.5, |time| sine(440.0, time));
        assert!(effect.process([0.5, 0.5])[0].abs() < 1e-3);
        effect.set("on", 0.0);
        play(&mut effect, 0.5, |time| sine(440.0, time));
        assert!((effect.process([0.5, 0.5])[0] - 0.5).abs() < 1e-3);
        let mut values = [0.0; 6];
        effect.publish(&mut values);
        assert_eq!(values[4], 0.0);
    }
}
