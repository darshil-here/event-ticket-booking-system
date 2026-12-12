/**
 * Clock seam: production wiring uses the system clock, while tests inject
 * a fake clock so time-dependent rules are deterministic.
 */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};
