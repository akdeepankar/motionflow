export { detectEnvironment, getMotionAvailability, requestMotionPermission } from "./permission.js";
export type { SensorEnv, MotionAvailability, PermissionOutcome } from "./permission.js";
export { normalizeTilt, SensorConfigError, createMotionSampler } from "./sampler.js";
export type { Tilt, MotionSample, MotionSampler, MotionSamplerOptions } from "./sampler.js";
