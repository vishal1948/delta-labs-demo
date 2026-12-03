// Browser demo only. The app's business code (src/main/db.js, repo.js) talks to better-sqlite3. In the demo the same
// SQL runs on sql.js (SQLite compiled to WebAssembly); this wraps it in the part of the better-sqlite3 API the app
// uses: new Database(), prepare().get/all/run/pluck(), transaction(), exec(), pragma().
export function makeDatabase(SQL) {
  return class Database {
    constructor() {
      this.raw = new SQL.Database();
      this.depth = 0;
    }

    prepare(sql) {
      const raw = this.raw;
      // better-sqlite3 takes named values as { name } for "@name"; sql.js wants the prefix in the key
      const params = (args) => {
        if (args.length === 1 && args[0] !== null && typeof args[0] === 'object' && !Array.isArray(args[0]))
          return Object.fromEntries(Object.entries(args[0]).map(([k, v]) => [`@${k}`, v === undefined ? null : v]));
        return args.flat().map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v));
      };
      const withStmt = (args, fn) => {
        const st = raw.prepare(sql);
        try { st.bind(params(args)); return fn(st); } finally { st.free(); }
      };
      let pluck = false;
      const row = (st) => (pluck ? st.get()[0] : st.getAsObject());
      const stmt = {
        pluck(on = true) { pluck = on; return stmt; },
        get: (...a) => withStmt(a, (st) => (st.step() ? row(st) : undefined)),
        all: (...a) => withStmt(a, (st) => { const out = []; while (st.step()) out.push(row(st)); return out; }),
        run: (...a) => {
          withStmt(a, (st) => { st.step(); });
          return { changes: raw.getRowsModified(), lastInsertRowid: raw.exec('SELECT last_insert_rowid()')[0].values[0][0] };
        },
      };
      return stmt;
    }

    // nested transactions (saveSettings inside a remote change, etc.) use savepoints
    transaction(fn) {
      return (...a) => {
        const name = `t${++this.depth}`;
        this.raw.run(`SAVEPOINT ${name}`);
        try { const r = fn(...a); this.raw.run(`RELEASE ${name}`); return r; }
        catch (e) { this.raw.run(`ROLLBACK TO ${name}`); this.raw.run(`RELEASE ${name}`); throw e; }
        finally { this.depth--; }
      };
    }

    exec(sql) { this.raw.exec(sql); return this; }

    pragma(text, opts = {}) {
      const r = this.raw.exec(`PRAGMA ${text}`);
      if (opts.simple) return r[0]?.values[0]?.[0];
      return r[0] ? r[0].values.map((v) => Object.fromEntries(r[0].columns.map((c, i) => [c, v[i]]))) : [];
    }

    close() {}
  };
}
