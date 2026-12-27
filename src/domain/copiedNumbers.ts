/** A booking, bill or claim number: capitals and digits together, such as XY8K2P or REF-IN-55910. Not a day with a time. */
const NUMBER = /(?<![\p{L}\p{N}-])(?!\d{4}-\d{2}-\d{2})(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9][A-Z0-9-]{3,}[A-Z0-9](?![\p{L}\p{N}])/gu;

const sharedStart = (a: string, b: string) => {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return i;
};

/**
 * Puts a number right that 105B began to copy from the source and then lost. For the PNR XY8K2P it ran into the year,
 * and wrote "XY8K2026" in the subject of a message to the airline. A number that is like none in the source stays.
 */
export function withNumbersFrom(source: string) {
  const real = [...new Set(source.match(NUMBER) ?? [])];
  return (text: string) =>
    text.replace(NUMBER, (written) => {
      if (real.includes(written)) return written;
      const [near, another] = real.filter((n) => sharedStart(n, written) >= Math.max(4, n.length / 2));
      return near && !another ? near : written;
    });
}
