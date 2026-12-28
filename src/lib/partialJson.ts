export type JsonPath = ReadonlyArray<string | number>;

export interface PartialJson {
  value: unknown;
  /** Where the writing stopped, such as ["tasks", 0, "title"]. Null once everything is closed. */
  at: JsonPath | null;
}

const LITERALS: Record<string, unknown> = { true: true, false: false, null: null };

/**
 * Reads JSON that a model is still writing. Of a text that isn't finished it gives the whole words: half of an amount is
 * another amount. An unfinished number or literal is left out, and so is everything after something that is no JSON.
 * It never throws, and it decides nothing: what is saved comes from the finished answer.
 */
export function partialJson(source: string): PartialJson {
  let i = source.indexOf("{");
  let at: JsonPath | null = null;
  const stop = (path: JsonPath): undefined => {
    at ??= path;
    return undefined;
  };
  const next = () => {
    while (i < source.length && " \n\r\t".includes(source[i]!)) i++;
    return source[i];
  };

  function string(path: JsonPath): string | undefined {
    const start = ++i;
    while (i < source.length && source[i] !== '"') i += source[i] === "\\" ? 2 : 1;
    const closed = source[i] === '"';
    let raw = source.slice(start, i);
    i++;
    if (!closed) {
      stop(path);
      raw = raw.slice(0, Math.max(raw.lastIndexOf(" "), raw.lastIndexOf("\n"), raw.lastIndexOf("\\n"), 0));
    }
    try {
      return JSON.parse(`"${raw.replace(/\r?\n/g, "\\n").replace(/\t/g, "\\t")}"`) as string;
    } catch {
      return stop(path);
    }
  }

  function list(path: JsonPath): unknown[] {
    const items: unknown[] = [];
    i++;
    if (next() === "]") {
      i++;
      return items;
    }
    while (at === null) {
      const item = value([...path, items.length]);
      if (item !== undefined) items.push(item);
      if (at !== null) break;
      const after = next();
      i++;
      if (after === "]") break;
      if (after !== ",") stop(path);
    }
    return items;
  }

  function object(path: JsonPath): Record<string, unknown> {
    const fields: Record<string, unknown> = {};
    i++;
    if (next() === "}") {
      i++;
      return fields;
    }
    while (at === null) {
      const name = next() === '"' ? string(path) : stop(path);
      if (name === undefined || next() !== ":") stop(path);
      if (at !== null || name === undefined) break;
      i++;
      const field = value([...path, name]);
      if (field !== undefined) fields[name] = field;
      if (at !== null) break;
      const after = next();
      i++;
      if (after === "}") break;
      if (after !== ",") stop(path);
    }
    return fields;
  }

  function value(path: JsonPath): unknown {
    const first = next();
    if (first === '"') return string(path);
    if (first === "{") return object(path);
    if (first === "[") return list(path);
    const word = /[^\s,\]}]*/y;
    word.lastIndex = i;
    const written = word.exec(source)![0];
    i += written.length;
    if (i >= source.length) return stop(path);
    if (written in LITERALS) return LITERALS[written];
    const number = Number(written);
    return written !== "" && Number.isFinite(number) ? number : stop(path);
  }

  return i < 0 ? { value: undefined, at: [] } : { value: value([]), at };
}

/** Whether nothing more is coming at this place. */
export const isClosed = ({ at }: PartialJson, path: JsonPath): boolean => at === null || path.some((step, i) => at[i] !== step);
