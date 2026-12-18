import {printStyleId} from './print-style.js';
export const WATER_LINE_INK = [20 / 255, 77 / 255, 104 / 255, 1];
export const waterInks=[WATER_LINE_INK,[.20,.54,.76],[.25,.40,.40],[.14,.49,.49]];
export const riverInk=(state:Parameters<typeof printStyleId>[0])=>waterInks[printStyleId(state)];
export const TRAFFIC_LINE_INK = [0.82, 0.39, 0.13, 0.94];
