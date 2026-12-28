import { createServer } from "node:http";
import Database from "libsql";

/**
 * A stand-in for the live database: SQLite in memory, behind the protocol that KalNahi speaks to Turso (Hrana 2 over
 * HTTP). Every trip takes a while, as over the network. A file on the same computer answers at once, and hides what a
 * trip costs. `GET /trips` says how many there were, and starts again from zero.
 *
 *   npx tsx scripts/timing/fakeTurso.ts 8010 10     then DATABASE_URL=http://127.0.0.1:8010
 */
interface Value {
  type: "null" | "integer" | "float" | "text" | "blob";
  value?: string | number;
  base64?: string;
}
interface Statement {
  sql?: string | null;
  sql_id?: number | null;
  args?: Value[];
  named_args?: Array<{ name: string; value: Value }>;
}
interface Condition {
  type: "ok" | "error" | "not" | "and" | "or" | "is_autocommit";
  step?: number;
  cond?: Condition;
  conds?: Condition[];
}
type Ask =
  | { type: "execute"; stmt: Statement }
  | { type: "batch"; batch: { steps: Array<{ condition?: Condition | null; stmt: Statement }> } }
  | { type: "sequence"; sql?: string | null; sql_id?: number | null }
  | { type: "store_sql"; sql_id: number; sql: string }
  | { type: "close_sql" | "close" | "get_autocommit" };

const port = Number(process.argv[2] ?? 8010);
const waitMs = Number(process.argv[3] ?? 10);
const db = new Database(":memory:");
let trips = 0;

const toSql = (v: Value) => (v.type === "null" ? null : v.type === "integer" ? BigInt(v.value!) : v.type === "blob" ? Buffer.from(v.base64!, "base64") : v.value);
const fromSql = (v: unknown): Value => {
  if (v === null || v === undefined) return { type: "null" };
  if (typeof v === "bigint") return { type: "integer", value: String(v) };
  if (typeof v === "number") return Number.isInteger(v) ? { type: "integer", value: String(v) } : { type: "float", value: v };
  if (typeof v === "string") return { type: "text", value: v };
  return { type: "blob", base64: Buffer.from(v as Uint8Array).toString("base64") };
};

function run({ sql, sql_id, args = [], named_args = [] }: Statement, stored: Map<number, string>) {
  const statement = db.prepare(sql ?? stored.get(sql_id!)!);
  const values = named_args.length > 0 ? [Object.fromEntries(named_args.map(({ name, value }) => [name.replace(/^[:@$]/, ""), toSql(value)]))] : args.map(toSql);
  if (statement.reader) {
    const cols = statement.columns().map(({ name }) => ({ name, decltype: null }));
    const rows = statement.raw().all(...values) as unknown[][];
    return { cols, rows: rows.map((row) => row.map(fromSql)), affected_row_count: 0, last_insert_rowid: null };
  }
  const { changes, lastInsertRowid } = statement.run(...values);
  return { cols: [], rows: [], affected_row_count: changes, last_insert_rowid: String(lastInsertRowid) };
}

function answer(ask: Ask, stored: Map<number, string>): object {
  switch (ask.type) {
    case "execute":
      return { type: "execute", result: run(ask.stmt, stored) };
    case "batch": {
      const results: unknown[] = [];
      const errors: unknown[] = [];
      const holds = (c: Condition): boolean => {
        if (c.type === "ok") return results[c.step!] != null;
        if (c.type === "error") return errors[c.step!] != null;
        if (c.type === "not") return !holds(c.cond!);
        if (c.type === "and") return c.conds!.every(holds);
        if (c.type === "or") return c.conds!.some(holds);
        return !db.inTransaction;
      };
      ask.batch.steps.forEach(({ condition, stmt }, i) => {
        results[i] = errors[i] = null;
        if (condition && !holds(condition)) return;
        try {
          results[i] = run(stmt, stored);
        } catch (err) {
          errors[i] = { message: (err as Error).message };
        }
      });
      return { type: "batch", result: { step_results: results, step_errors: errors } };
    }
    case "sequence":
      db.exec(ask.sql ?? stored.get(ask.sql_id!)!);
      return { type: "sequence" };
    case "store_sql":
      stored.set(ask.sql_id, ask.sql);
      return { type: "store_sql" };
    case "get_autocommit":
      return { type: "get_autocommit", is_autocommit: !db.inTransaction };
    default:
      return { type: ask.type };
  }
}

createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const reply = (body: object) => res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  if (req.url === "/trips") {
    reply({ trips });
    trips = 0;
    return;
  }
  trips++;
  await new Promise((resolve) => setTimeout(resolve, waitMs));
  const { requests } = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { requests: Ask[] };
  const stored = new Map<number, string>();
  const results = requests.map((ask) => {
    try {
      return { type: "ok", response: answer(ask, stored) };
    } catch (err) {
      return { type: "error", error: { message: (err as Error).message } };
    }
  });
  reply({ baton: null, base_url: null, results });
}).listen(port, "127.0.0.1", () => console.log(`A stand-in for Turso on http://127.0.0.1:${port}, ${waitMs} ms a trip`));
