// Step 22 of the proof: what the trailer is. Data for scripts/proof/22-trailer.mjs, which plays it in the page.
//
// A step is one object; what it may hold, in the order it is done:
//
//   keep: 'name'      from here every frame is kept, as a stretch of that name (fadeIn, fadeOut: seconds of the
//                     picture; sound: { before, ring, ringFade }: see cutSound in 22-trailer.mjs)
//   drop: true        from here frames are played and not kept (the page's time goes on: a cut in the film)
//   mark: 'name'      this moment, by name ('scare' is where the check looks at every frame)
//   css: '...'        the rig's own style sheet in the page is this from here on (to hide a line of text, say)
//   press: 'pad-…'    a pad, pressed as a key presses it
//   place: {x, z, yaw}   she is put somewhere (unseen)
//   tapFloor: [x, z]  a tap on the floor at that place of the room (metres): she goes there
//   tapOut: 0..1      a tap below where the floor ends, that far across the picture: she comes out to the camera
//   do: () => …       anything else, in the page
//   hold: seconds     the page plays on for so long
//   until: (s) => …   the page plays on until this is so (s: the page's state, `look` in 22-trailer-page.js);
//                     most: seconds it may take before the take is given up, say: what is waited for, in words
//   only: 'wide' | 'tall'   the step is for one of the two films
//
// Waits are on what the page says is so, not on counts of frames: a room that takes longer over something makes a
// film that is longer there, not a film that is wrong.
export const CARDS = {
  warning: {
    seconds: 3,
    html: '<span class="tag">Warning</span><h1>This is very scary.</h1><p>Only watch if you are OK with being scared.</p>',
  },
  end: {
    seconds: 3.5,
    html: '<h1 class="name">Scaryyy</h1>',
  },
};

/** The one master over the whole film's sound. */
export const MASTER = {
  lufs: -14,        // how loud the whole is to be (integrated)
  ceiling: -1.2,    // the limiter's ceiling, dBFS (the encoder adds a little: the file is checked again)
  cross: 0.06,      // the cross-fade at a cut, seconds
  video: '12M',
};

/** Hints are how-to-play lines for a visitor: not in a film. */
const NO_HINTS = '#caption.is-hint, #stage { visibility: hidden !important; }';
/** The pads, the lines and the label fade away: from here the picture is the room alone. */
const NO_PAGE = `${NO_HINTS} #deck, #stage, #label, #caption, #spot { transition: opacity 0.6s ease-out !important; opacity: 0 !important; }`;
/** The phone's film: with the pads gone the room grows down over where they were, to the full height of the picture. */
const FILL = `#app { padding-bottom: 0 !important; transition: padding-bottom 1.4s ease-in-out !important; } #view { --part: 0.3 !important; }`;

export const SHOTS = {
  // the page as a run that has started (no count), full-size pictures
  url: { phase: 'run' },
  // where the cartoon is when the take begins (seconds into its 109.6), and the seed of the page's chance
  tv: 46,
  seed: 7,
  most: 170,
  tail: 8,
  steps: [
    // she waits unseen at the front of the room, behind the couch and Jo's back
    { css: NO_HINTS, place: { x: 4.0, z: 3.5 } },
    // (the phone's picture is a part of the room that keeps her in it: nearer the couch, it holds Jo and his television too)
    { place: { x: 2.5, z: 3.5 }, only: 'tall' },
    // her face (scare3d.js) is asked for at once, as the page does where there is no door to tap
    { do: () => window.__proof.scare3d?.load() },
    { until: (s) => s.her3d?.ready, most: 20, say: 'her face is loaded' },
    { hold: 2.5 },

    // ---- the room, calm: Jo, his cartoon, the pads
    { keep: 'calm', fadeIn: 0.6, sound: { before: 1.2 } },
    { hold: 3.0 },

    // ---- the lamp is cut; Jo looks up, gets up, and switches it back on (his walk back to the couch is left out)
    { keep: 'lamp', press: 'pad-lamp' },
    { until: (s) => s.jo === 'rise', most: 12, say: 'Jo gets up' },
    { until: (s) => s.lampOn, most: 40, say: 'Jo has switched the lamp back on' },
    { hold: 1.2 },
    { drop: true },
    { until: (s) => s.jo === 'sitdown' || s.jo === 'sit', most: 40, say: 'Jo is back at his seat, his back to the room' },
    { hold: 0.6 },

    // ---- she shows herself behind him, and comes round in her jumps; then she is gone again
    { keep: 'ghost', press: 'pad-ghost' },
    { hold: 1.4 },
    { tapFloor: [3.0, 3.3] }, { hold: 0.1 },
    { until: (s) => !s.her.moving, most: 15, say: 'she stands behind the couch' },
    { hold: 0.9 },
    { press: 'pad-ghost' },
    { until: (s) => s.shown < 0.02, most: 5, say: 'she is hidden' },
    { hold: 0.4 },
    // (unseen, she goes round to before him: past the lamp, then back toward him, so that she ends turned to him)
    { drop: true },
    { tapFloor: [2.75, 0.75] }, { hold: 0.1 },
    { until: (s) => !s.her.moving, most: 15, say: 'she is by the television' },
    { tapFloor: [2.3, 1.35] }, { hold: 0.1 },
    { until: (s) => !s.her.moving, most: 15, say: 'she stands before Jo' },
    { hold: 0.3 },
    { until: (s) => s.her3d?.would?.facingJo, most: 1, say: 'she is turned to Jo, where he can see her' },

    // ---- in the room, she screams at him: Jo sees her, and is out of the door
    { keep: 'room', press: 'pad-scare' },
    { until: (s) => s.scaring, most: 2, say: 'her scream in the room' },
    { until: (s) => s.joFright, most: 2, say: 'Jo takes fright' },
    { until: (s) => !s.scaring, most: 6, say: 'the scream in the room is over' },
    { press: 'pad-ghost' },
    { until: (s) => s.jo === 'gone', most: 20, say: 'Jo is out of the room' },

    // ---- the room is hers; she comes out of it, up to the camera
    { keep: 'out', css: NO_PAGE, only: 'wide' },
    { keep: 'out', css: `${NO_PAGE} ${FILL}`, grow: true, only: 'tall' },
    { hold: 1.0 },
    { tapOut: 0.5 },
    { until: (s) => s.out > 2.7 && !s.her.moving, most: 30, say: 'she is at the glass' },
    { hold: 0.9 },

    // ---- the scare at the glass: her face comes through it and she screams, and stays there; the film ends on her
    { keep: 'scare', mark: 'scare', press: 'pad-scare', sound: { ring: 0.9, ringFade: 0.9 } },
    { until: (s) => s.scaring, most: 2, say: 'her face' },
    { until: (s) => s.her3d?.held || s.scareFace === 'black' || !s.scaring, most: 3, say: 'she is held at the glass' },
    { hold: 2.4 },
  ],
};
