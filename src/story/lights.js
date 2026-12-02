// Traffic-light colouring for the corridor's signalised junctions.
//
// Each SUMO junction has a state string with one character per controlled
// lane-to-lane link, e.g. "rrGGyy" or "GGGGGrrr":
//   G = green (priority)   g = green (must yield)   y = yellow
//   r = red   (others like o/O/u/s exist but are rare in this run)
// The site draws ONE dot per junction, so the string has to be reduced to a
// single colour.

export const LIGHT_COLORS = {
  green: [0.21, 0.78, 0.48],
  yellow: [0.95, 0.79, 0.30],
  red: [0.90, 0.28, 0.30],
};

/**
 * Reduce a SUMO junction state string to one dot colour.
 * @param {string} state  e.g. "rrGGyy"
 * @returns {number[] | null}  an [r, g, b] entry from LIGHT_COLORS, or null to hide the dot
 */
export function lightColor(state) {
  // TODO(human): decide how a multi-link state becomes one colour.
  return null;
}
