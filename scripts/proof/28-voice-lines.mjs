// The lines (our own words) for scripts/proof/28-voice-takes.mjs. name: { voice, text, stability, seed }
// Her: the stock voice "Lily" whispering (her own character; nobody's voice cloned). Jo: the stock voice "Eric".
// The test_ takes chose the voices (pyin: her whisper 0.00 voiced; Eric 129 Hz against Chris 176 Hz).
const her = (text, more) => ({ voice: 'Lily', text, ...more });
const jo = (text, more) => ({ voice: 'Eric', text, ...more });
export const TAKES = {
  test_her_lily: her('[whispering] Jo...'),
  test_her_charlotte: { voice: 'Charlotte', text: '[whispering] Jo...' },
  test_jo_chris: { voice: 'Chris', text: 'Hello?' },
  test_jo_eric: jo('Hello?'),
  // ---- her
  her_jo_a: her('[whispering] Jo...', { seed: 11 }),
  her_jo_b: her('[whispering] Jo... Jooo...', { seed: 12 }),
  her_turn: her('[whispering] Turn around.', { seed: 13 }),
  her_never: her('[whispering] I never left.', { seed: 14 }),
  her_sit: her('[whispering] Sit with me, Jo.', { seed: 15 }),
  her_dont: her("[whispering] Don't look away.", { seed: 16 }),
  her_cold: her('[whispering] So cold in here...', { seed: 17 }),
  her_shh: her('[whispering] Shhhhh...', { seed: 18 }),
  her_laugh: her('[whispering] [laughs softly] heh... heh heh... hh.', { seed: 19 }),
  her_inhale: her('[inhales sharply, a wet rattling breath] Hhhhhhh...', { seed: 20 }),
  her_hum_src_a: her('[humming softly] Mmmmm... mmmmm... mmmmm... mmmmmm.', { seed: 21, stability: 0.5 }),
  her_hum_src_b: her('[humming a slow lullaby] Mmm mmm mmm mmmmm.', { seed: 22, stability: 0.5 }),
  // (second seeds: the words check heard "I never", "So cool", "Sit with me", "Okay." on the first)
  her_never_v2: her('[whispering] I never... left.', { seed: 54 }),
  her_cold_v2: her("[whispering] It's so cold in here...", { seed: 57 }),
  her_sit_v2: her('[whispering] Sit with me... Jo.', { seed: 55 }),
  // ---- Jo
  jo_okay_v2: jo('[to himself, shaky] Okay... okay.', { seed: 56 }),
  jo_hello: jo('Hello?', { seed: 31 }),
  jo_hello_b: jo('[nervously] ...Hello?', { seed: 32 }),
  jo_mara: jo('Mara? ...Is that you?', { seed: 33 }),
  jo_whos: jo("Who's there?", { seed: 34 }),
  jo_laugh: jo('[nervous laugh] Heh. Okay... heh.', { seed: 35 }),
  jo_okay: jo('[to himself, shaky] Okay. Okay.', { seed: 36 }),
  jo_breath: jo('[holds his breath] ... [exhales shakily]', { seed: 37 }),
  jo_no: jo('[scared] ...no. No no no no.', { seed: 38 }),
  jo_bolt: jo('[shouting in panic] No! Get away!', { seed: 39 }),
  jo_house: jo("[muttering to himself] It's just the house. Just the old house.", { seed: 40 }),
  jo_mara_b: jo('[whispering, scared] Mara...?', { seed: 41 }),
  jo_stop: jo('[shaky] Stop it. Please... stop.', { seed: 42 }),
};
