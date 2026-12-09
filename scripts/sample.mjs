import { mkdir, writeFile } from 'node:fs/promises';

const directory = new URL('../app/samples/', import.meta.url);
await mkdir(directory, { recursive: true });
const places = [
  ['Freshwater Gate', 'Survey the shallow channel after a dry week.'],
  ['Sedge Marsh', 'Record the transition between mineral bank and the seasonal reedbed.'],
  ['East Inlet', 'Follow the high tide marker from the footbridge to the eastern gauge.'],
  ['Willow Island', 'Locate the shore posts from the service track and compare waterlines.'],
  ['Outer Flats', 'Inspect channels left exposed between tides.'],
  ['Harbour Sill', 'Take repeat readings from the seaward wall.'],
  ['Clay Bank', 'Document the exposed layers and the established footpath.'],
  ['Western Pools', 'Observe the isolated basins before the incoming tide.'],
  ['Beach Transect', 'Follow the fixed plot from the high path toward the water.'],
  ['Spit Survey', 'Examine the change from bank protection to open tidal flats.'],
  ['North Breakwater', 'Check the low markers and the approach from the main channel.'],
  ['Final Soundings', 'Review the last survey stations before returning to the harbour.'],
];
const subjects = [
  'Bank material', 'Morning waterline', 'Cross-section', 'Reference post', 'Weather history',
  'Track inspection', 'Level notes', 'Gauge approach', 'Footpath section', 'Low point',
  'Ground cover', 'Tide timing', 'Shore observations', 'Stone shelf', 'Marker alignment',
  'Surface condition', 'View from the bridge', 'Boundary check', 'Tidal return', 'Survey summary',
];
const fieldText = [
  'The numbered boards provide a repeatable reference when the waterline cannot be seen directly. Start at the up-channel end and complete the bank observations before consulting the readings from the previous survey.',
  'At the bend the path widens near a short row of posts. Keep the reference marks in view and compare their height above the exposed sediment. A level change is easier to spot by returning to the same marked board.',
  'The soft bank and the reedbed meet across a wide transition. Describe the shape of the edge first. Distinguish visible gaps in the cover from the continuous strip of exposed mud above the lower marker.',
  'If two observers disagree, record both views with their stations. Revisit from the service path and check for pooled water behind the edge before deciding which observation belongs to the main channel.',
  'The approach changes at the top of the flats. Ordinary walking distance along the near bank looks shorter than the direct line across the channel. Use the permanent station identifiers when transferring the measurements.',
  'After the heavy tide there may be a second patch of wet ground behind the line of reeds. Allow time for the water to drain. Photograph the dry reference board before putting the observation in the handover notes.',
];
const chapters = places.map(([title, description], group) => ({
  id: 'reach-' + (group + 1),
  title,
  description,
  blocks: subjects.map((subject, index) => {
    const n = group * subjects.length + index;
    const paragraphs = Array.from({ length: 1 + n % 5 }, (_, i) => fieldText[(n * 5 + i) % fieldText.length]);
    const base = { id: 'reading-' + (n + 1), title: subject, paragraphs };
    if (n % 8 === 2) {
      return {
        ...base,
        kind: 'table',
        columns: ['Station', 'Depth', 'Bank condition'],
        rows: Array.from({ length: n === 122 ? 90 : 6 + n % 13 }, (_, row) => [
          'T' + (n + 1) + ' / ' + (row + 1),
          ((row * 11 + n) % 260) + ' cm',
          ['Lower marker visible', 'Reedy edge · depth read from board', 'Dry ledge and soft bank'][row % 3],
        ]),
      };
    }
    if (n % 5 === 3) {
      return {
        ...base,
        kind: 'record',
        caption: 'Handover ' + (n + 1),
        notes: Array.from({ length: 3 + n % 11 }, (_, i) => fieldText[(n + i) % fieldText.length]),
      };
    }
    if (n % 7 === 4) {
      return {
        ...base,
        kind: 'procedure',
        steps: Array.from({ length: 2 + n % 5 }, (_, i) => ({
          name: ['Check station', 'Record reading', 'Cross-check level', 'Note the approach', 'Repeat from post', 'Enter handover'][i],
          detail: fieldText[(n + i) % fieldText.length],
        })),
      };
    }
    return { ...base, kind: 'essay' };
  }),
}));
const manual = {
  format: 1,
  id: 'estuary-survey',
  edition: '2026.1',
  title: 'Estuary Survey Field Manual',
  chapters,
};
const revised = structuredClone(manual);
revised.edition = '2026.2';
revised.chapters[1].blocks.splice(2, 1);
revised.chapters[4].blocks[0].title = 'Rediscovered bank material';
for (const [name, data] of [['estuary.json', manual], ['estuary-revised.json', revised]]) {
  await writeFile(new URL(name, directory), JSON.stringify(data, null, 2) + '\n');
}
