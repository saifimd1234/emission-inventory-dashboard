/* Alert level for a junction: the grid cell it sits in carries more than this
   many grams per hour of the chosen pollutant. */
import type { JunctionPaint } from './engine';

export const ALERT_G_HR = 300;

export const isAlert = (p: JunctionPaint) => p.row >= 0 && p.load > ALERT_G_HR;

/* Junctions over the level, worst first. */
export const alertJunctions = (list: JunctionPaint[]) =>
  list.filter(isAlert).sort((a, b) => b.load - a.load);
