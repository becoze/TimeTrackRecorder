/** Both Home date labels reveal the month spiral from the pressed label. */
export const calendarReveal = {
  spring: { stiffness: 280, damping: 28, mass: 1 },
  openAt: 0.72,
  overshoot: 1.08,
  fadeMs: 220,
} as const;
