/** Public API of the analysis engine (browser + Node, no dependencies). */
export { haversine } from './geo.js';
export { parseGPX } from './gpx.js';
export { buildTrack, fillElevation, resample, smooth, buildProfile, indexAtKm } from './profile.js';
export { turningPoints, mergeLegs, trimLeg, detectSegments, rankByFiets } from './segments.js';
export { segmentStats, segmentForRange, steepestWindow, climbCategory, fietsIndex } from './stats.js';
export { GRADE_CLASSES, gradeClass, gradeColor, gradeBins } from './grades.js';
export { projectWaypoints } from './waypoints.js';
export { fetchDemElevation, demSpacing, DemRateLimitError, DEM_LIMITS } from './dem.js';
export { analyze, DEFAULT_OPTIONS } from './analyze.js';
export {
  planRace, adviseRace, gradeFactor, minettiCost, modeForGrade, parseDuration, parsePace,
  fmtDuration, fmtPace, fmtClock, STRATEGY_DEFAULTS, TECHNICALITY, MODES,
  projectFromCheckpoint, elapsedFromClock, FINISH_KEY, predictFinish,
} from './strategy.js';
export { sunTimes, guessUtcOffset, darkSections, fmtMinutes } from './daylight.js';
export {
  resolveRunner, physiologyForPlan, sustainableIntensity, danielsVdot, vo2At, speedForVo2, effCost, autoCap, zoneBpm, RUNNER_DEFAULTS, HR_ZONES,
} from './physiology.js';
export { fetchLegWeather, weatherSource, weatherSummary } from './weather.js';
export { parseRaceTime, checkReference, vo2FromReference, syntheticCourse, RACE_PRESETS, PACE_LIMITS, VO2_LIMITS } from './reference.js';
export { climbStrategy } from './climb-plan.js';
export { improvementPlan, trainingPhases, weeksUntil, vo2GainRate, VO2_GAIN_PER_4W, VO2_GAIN_CAP, GAP_THRESHOLD, DURABILITY_GAIN, DESCENT_GAIN } from './improve.js';
export { planRecord, exportPlan, toJSON, toCSV, toMarkdown, toGPX, toHTML, planFileStem, EXPORT_FORMATS } from './plan-export.js';
export { toRaceCardHTML, profileSVG, CARD_SIZES } from './race-card.js';
