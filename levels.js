/* Swingwater — 25 handcrafted levels.
   World size is 1280 x 720. The sea surface is at y = 560.
   Dock tops sit at y = 532 so the deck floats on the water.

   Level fields:
     id       1..25
     name     level name
     pivots   one pivot, or two in a row (the lantern is caught by the next pivot)
     rope     starting rope length
     ropeMin / ropeMax   rope length limits (arrow keys / on-screen buttons)
     start    starting angle in radians from straight down (negative = left)
     target   floating dock: x centre, y top, w width, optional move {range, speed, phase}
     obstacles  spire {x, top, w} | log {x, y, w, h, range, speed, phase} | gust {x, y, w, h, ax, ay}
     par      target push count (fewest pushes a clean clear needs)
     hint     one short line shown when the level starts
*/
(function (global) {
  'use strict';

  var LEVELS = [
    {
      id: 1, name: 'First Light',
      pivots: [{ x: 250, y: 170 }],
      rope: 250, ropeMin: 160, ropeMax: 320, start: -0.5,
      target: { x: 760, y: 532, w: 120 },
      obstacles: [],
      par: 2,
      hint: 'Hold to push. Let go to fly.'
    },
    {
      id: 2, name: 'Open Water',
      pivots: [{ x: 240, y: 160 }],
      rope: 260, ropeMin: 170, ropeMax: 330, start: -0.55,
      target: { x: 900, y: 532, w: 110 },
      obstacles: [],
      par: 2,
      hint: 'Push on the side the lantern swings toward.'
    },
    {
      id: 3, name: 'Reef Tooth',
      pivots: [{ x: 250, y: 160 }],
      rope: 250, ropeMin: 160, ropeMax: 320, start: -0.5,
      target: { x: 880, y: 532, w: 110 },
      obstacles: [{ type: 'spire', x: 620, top: 455, w: 90 }],
      par: 2,
      hint: 'Clear the rock spire.'
    },
    {
      id: 4, name: 'Twin Reefs',
      pivots: [{ x: 230, y: 150 }],
      rope: 250, ropeMin: 160, ropeMax: 320, start: -0.5,
      target: { x: 1010, y: 532, w: 105 },
      obstacles: [
        { type: 'spire', x: 555, top: 470, w: 80 },
        { type: 'spire', x: 800, top: 498, w: 70 }
      ],
      par: 3,
      hint: 'Arcing over both spires.'
    },
    {
      id: 5, name: 'Driftwood',
      pivots: [{ x: 250, y: 160 }],
      rope: 250, ropeMin: 160, ropeMax: 320, start: -0.5,
      target: { x: 920, y: 532, w: 110 },
      obstacles: [{ type: 'log', x: 720, y: 538, w: 120, h: 22, range: 85, speed: 1.1, phase: 0 }],
      par: 3,
      hint: 'A drifting log crosses the water.'
    },
    {
      id: 6, name: 'Long Rope',
      pivots: [{ x: 250, y: 125 }],
      rope: 305, ropeMin: 190, ropeMax: 360, start: -0.45,
      target: { x: 1010, y: 532, w: 105 },
      obstacles: [],
      par: 3,
      hint: 'Longer rope, longer reach.'
    },
    {
      id: 7, name: 'Low Pivot',
      pivots: [{ x: 260, y: 285 }],
      rope: 205, ropeMin: 120, ropeMax: 260, start: -0.55,
      target: { x: 800, y: 532, w: 115 },
      obstacles: [{ type: 'spire', x: 590, top: 430, w: 85 }],
      par: 2,
      hint: 'The pivot sits low. Shorten the rope to pump energy.'
    },
    {
      id: 8, name: 'Fair Wind',
      pivots: [{ x: 250, y: 160 }],
      rope: 250, ropeMin: 160, ropeMax: 320, start: -0.5,
      target: { x: 930, y: 532, w: 110 },
      obstacles: [{ type: 'gust', x: 520, y: 290, w: 250, h: 280, ax: 380, ay: -30 }],
      par: 2,
      hint: 'A gust carries the lantern to the right.'
    },
    {
      id: 9, name: 'Headwind',
      pivots: [{ x: 250, y: 160 }],
      rope: 250, ropeMin: 160, ropeMax: 320, start: -0.5,
      target: { x: 880, y: 532, w: 110 },
      obstacles: [{ type: 'gust', x: 560, y: 300, w: 240, h: 270, ax: -360, ay: 0 }],
      par: 3,
      hint: 'Wind pushes back. Fly high and late.'
    },
    {
      id: 10, name: 'The Narrows',
      pivots: [{ x: 250, y: 160 }],
      rope: 250, ropeMin: 160, ropeMax: 320, start: -0.5,
      target: { x: 960, y: 532, w: 110 },
      obstacles: [
        { type: 'spire', x: 610, top: 410, w: 80 },
        { type: 'spire', x: 800, top: 470, w: 80 }
      ],
      par: 3,
      hint: 'Thread the gap between the spires.'
    },
    {
      id: 11, name: 'Second Rope',
      pivots: [{ x: 210, y: 150 }, { x: 590, y: 250 }],
      rope: 250, ropeMin: 160, ropeMax: 320, start: -0.5,
      target: { x: 1100, y: 532, w: 105 },
      obstacles: [],
      par: 3,
      hint: 'Fling toward the second pivot. The rope catches you.'
    },
    {
      id: 12, name: 'Timber Tide',
      pivots: [{ x: 250, y: 160 }],
      rope: 250, ropeMin: 160, ropeMax: 320, start: -0.5,
      target: { x: 950, y: 532, w: 110 },
      obstacles: [
        { type: 'log', x: 600, y: 538, w: 110, h: 22, range: 70, speed: 1.3, phase: 0 },
        { type: 'log', x: 800, y: 538, w: 90, h: 22, range: 45, speed: 0.9, phase: 1.4 }
      ],
      par: 3,
      hint: 'Two logs, two rhythms. Time the arc.'
    },
    {
      id: 13, name: 'Wandering Dock',
      pivots: [{ x: 250, y: 160 }],
      rope: 250, ropeMin: 160, ropeMax: 320, start: -0.5,
      target: { x: 860, y: 532, w: 115, range: 110, speed: 1.2, phase: 0 },
      obstacles: [],
      par: 3,
      hint: 'The dock drifts left and right. Read its rhythm.'
    },
    {
      id: 14, name: 'Updraft',
      pivots: [{ x: 250, y: 160 }],
      rope: 250, ropeMin: 160, ropeMax: 320, start: -0.5,
      target: { x: 960, y: 532, w: 110 },
      obstacles: [{ type: 'gust', x: 600, y: 330, w: 230, h: 210, ax: 120, ay: -760 }],
      par: 3,
      hint: 'Rising air holds the lantern up.'
    },
    {
      id: 15, name: 'Needle Rock',
      pivots: [{ x: 230, y: 150 }],
      rope: 260, ropeMin: 160, ropeMax: 330, start: -0.5,
      target: { x: 1050, y: 532, w: 105 },
      obstacles: [{ type: 'spire', x: 650, top: 335, w: 68 }],
      par: 3,
      hint: 'A tall needle. Go high or go around.'
    },
    {
      id: 16, name: 'Slack Line',
      pivots: [{ x: 250, y: 160 }],
      rope: 250, ropeMin: 115, ropeMax: 300, start: -0.5,
      target: { x: 1000, y: 532, w: 110 },
      obstacles: [{ type: 'log', x: 700, y: 538, w: 140, h: 24, range: 110, speed: 1.35, phase: 0.4 }],
      par: 3,
      hint: 'Shorten the rope while swinging to gain speed.'
    },
    {
      id: 17, name: 'Twin Pivots',
      pivots: [{ x: 200, y: 140 }, { x: 560, y: 240 }],
      rope: 255, ropeMin: 160, ropeMax: 330, start: -0.5,
      target: { x: 1050, y: 532, w: 105 },
      obstacles: [{ type: 'spire', x: 790, top: 500, w: 70 }],
      par: 3,
      hint: 'Catch the second rope, then pump again.'
    },
    {
      id: 18, name: 'The Gate',
      pivots: [{ x: 250, y: 160 }],
      rope: 250, ropeMin: 160, ropeMax: 320, start: -0.5,
      target: { x: 990, y: 532, w: 105 },
      obstacles: [
        { type: 'spire', x: 590, top: 385, w: 85 },
        { type: 'spire', x: 770, top: 470, w: 80 }
      ],
      par: 3,
      hint: 'High over the first spire, low through the gate.'
    },
    {
      id: 19, name: 'Drifting Target',
      pivots: [{ x: 230, y: 150 }],
      rope: 250, ropeMin: 160, ropeMax: 320, start: -0.5,
      target: { x: 900, y: 532, w: 110, range: 100, speed: 1.4, phase: 0.6 },
      obstacles: [{ type: 'log', x: 650, y: 538, w: 110, h: 22, range: 70, speed: 1.0, phase: 0 }],
      par: 3,
      hint: 'A moving dock and a moving log.'
    },
    {
      id: 20, name: 'Crosswind',
      pivots: [{ x: 240, y: 155 }],
      rope: 255, ropeMin: 160, ropeMax: 320, start: -0.5,
      target: { x: 1000, y: 532, w: 110, range: 70, speed: 1.1, phase: 0 },
      obstacles: [
        { type: 'gust', x: 560, y: 230, w: 260, h: 190, ax: 420, ay: 180 },
        { type: 'spire', x: 760, top: 490, w: 80 }
      ],
      par: 3,
      hint: 'Crosswind over the spire.'
    },
    {
      id: 21, name: 'High Catch',
      pivots: [{ x: 190, y: 130 }, { x: 545, y: 165 }],
      rope: 260, ropeMin: 160, ropeMax: 330, start: -0.5,
      target: { x: 1120, y: 532, w: 105 },
      obstacles: [{ type: 'log', x: 820, y: 538, w: 110, h: 22, range: 60, speed: 1.1, phase: 0.8 }],
      par: 4,
      hint: 'The second pivot hangs high. Let the rope catch you.'
    },
    {
      id: 22, name: 'Rock Garden',
      pivots: [{ x: 220, y: 150 }],
      rope: 260, ropeMin: 160, ropeMax: 330, start: -0.5,
      target: { x: 1080, y: 532, w: 100 },
      obstacles: [
        { type: 'spire', x: 520, top: 450, w: 80 },
        { type: 'spire', x: 690, top: 360, w: 70 },
        { type: 'spire', x: 860, top: 480, w: 80 }
      ],
      par: 3,
      hint: 'Three spires. Pick your arc.'
    },
    {
      id: 23, name: 'Night Tide',
      pivots: [{ x: 230, y: 150 }],
      rope: 255, ropeMin: 160, ropeMax: 330, start: -0.5,
      target: { x: 900, y: 532, w: 110, range: 120, speed: 1.5, phase: 0 },
      obstacles: [
        { type: 'gust', x: 540, y: 300, w: 220, h: 230, ax: 0, ay: -640 },
        { type: 'log', x: 700, y: 538, w: 110, h: 22, range: 80, speed: 1.2, phase: 1.0 }
      ],
      par: 3,
      hint: 'Rising air, drifting wood, moving dock.'
    },
    {
      id: 24, name: 'Second Wind',
      pivots: [{ x: 190, y: 140 }, { x: 560, y: 250 }],
      rope: 255, ropeMin: 160, ropeMax: 330, start: -0.5,
      target: { x: 1060, y: 532, w: 105, range: 60, speed: 1.2, phase: 0.5 },
      obstacles: [{ type: 'spire', x: 820, top: 495, w: 70 }],
      par: 3,
      hint: 'Two ropes, a moving dock, one spire.'
    },
    {
      id: 25, name: 'Last Light',
      pivots: [{ x: 200, y: 140 }, { x: 570, y: 250 }],
      rope: 255, ropeMin: 160, ropeMax: 330, start: -0.5,
      target: { x: 1050, y: 532, w: 105, range: 80, speed: 1.3, phase: 0.3 },
      obstacles: [
        { type: 'spire', x: 800, top: 485, w: 75 },
        { type: 'gust', x: 880, y: 300, w: 230, h: 220, ax: 160, ay: -120 }
      ],
      par: 3,
      hint: 'Everything you know. Bring the lantern home.'
    }
  ];

  global.SWINGWATER_LEVELS = LEVELS;
})(typeof window !== 'undefined' ? window : globalThis);
