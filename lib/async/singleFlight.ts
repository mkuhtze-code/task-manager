/** Shares one in-flight async call between callers; clears when it settles. */
export function createSingleFlight<T>() {
  let inFlight: Promise<T> | null = null;
  return {
    run(fn: () => Promise<T>): Promise<T> {
      if (inFlight) return inFlight;
      const promise = fn();
      inFlight = promise;
      const clear = () => {
        if (inFlight === promise) inFlight = null;
      };
      promise.then(clear, clear);
      return promise;
    },
  };
}
