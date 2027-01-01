// The 18 square sides of the mixed die (a rhombicuboctahedron; its eight triangles stay empty): how far each one is turned
// up and around, in degrees. In the order of MIX in shared/rules.js, so that squares that touch never have the same colour.
export const SIDES_18 = [
  [0, 90], [0, -90], [45, 0], [-45, 0], [45, 180], [-45, 180], // yellow
  [-90, 0], [90, 0], [0, 45], [0, -45], [0, 135], [0, -135], // red
  [0, 0], [0, 180], [45, 90], [-45, 90], [45, -90], [-45, -90], // blue
];
