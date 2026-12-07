// A clock a test moves by hand, in epoch milliseconds. `sleep` advances it instead
// of waiting.
export function fakeClock(start = 0) {
  let time = start;
  return {
    now: () => time,
    advance: (ms: number): void => {
      time += ms;
    },
    sleep: async (ms: number): Promise<void> => {
      time += ms;
    },
  };
}
