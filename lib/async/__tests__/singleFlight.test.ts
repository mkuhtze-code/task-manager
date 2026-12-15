import { describe, expect, it, vi } from 'vitest';
import { createSingleFlight } from '../singleFlight';

describe('createSingleFlight', () => {
  it('shares one in-flight call and allows a later call', async () => {
    const flight = createSingleFlight<number>();
    let resolve!: (value: number) => void;
    const firstFn = vi.fn(() => new Promise<number>((r) => { resolve = r; }));
    const first = flight.run(firstFn);
    const second = flight.run(firstFn);
    resolve(7);
    await expect(Promise.all([first, second])).resolves.toEqual([7, 7]);
    expect(firstFn).toHaveBeenCalledTimes(1);

    const nextFn = vi.fn(async () => 8);
    await expect(flight.run(nextFn)).resolves.toBe(8);
    expect(nextFn).toHaveBeenCalledTimes(1);
  });

  it('clears the in-flight slot after a failure', async () => {
    const flight = createSingleFlight<number>();
    await expect(flight.run(async () => { throw new Error('no'); })).rejects.toThrow('no');
    await expect(flight.run(async () => 3)).resolves.toBe(3);
  });
});
