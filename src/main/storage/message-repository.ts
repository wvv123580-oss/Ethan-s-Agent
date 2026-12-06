import type { NormalizedMessage } from '../../shared/types/provider';
export interface SqliteConnection {
    exec(sql: string): void;
    prepare(sql: string): {
        run(...args: unknown[]): unknown;
        get(...args: unknown[]): Record<string, unknown> | undefined;
        all(...args: unknown[]): Record<string, unknown>[];
    };
    close(): void;
}
/** Message changes share a transaction with metadata. Legacy app_state remains a migration backup. */
export class MessageRepository {
    private known = new Map<string, {
        reference: NormalizedMessage[];
        length: number;
    }>();
    private fts = false;
    constructor(private db: SqliteConnection) {
        db.exec(`CREATE TABLE IF NOT EXISTS messages_v2 (
      session_id TEXT NOT NULL, position INTEGER NOT NULL, id TEXT NOT NULL,
      body TEXT NOT NULL, search_text TEXT NOT NULL, PRIMARY KEY(session_id,position));
      CREATE INDEX IF NOT EXISTS messages_v2_id ON messages_v2(id);`);
        try {
            const exists = db.prepare("SELECT name FROM sqlite_master WHERE name='messages_fts'").get();
            db.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(search_text,content='messages_v2',content_rowid='rowid',tokenize='trigram');
        CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages_v2 BEGIN INSERT INTO messages_fts(rowid,search_text) VALUES(new.rowid,new.search_text); END;
        CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages_v2 BEGIN INSERT INTO messages_fts(messages_fts,rowid,search_text) VALUES('delete',old.rowid,old.search_text); END;`);
            if (!exists)
                db.exec("INSERT INTO messages_fts(messages_fts) VALUES('rebuild')");
            this.fts = true;
        }
        catch { /* Older SQLite builds retain parameterized substring search. */ }
    }
    load(): Record<string, NormalizedMessage[]> {
        const result: Record<string, NormalizedMessage[]> = {};
        for (const row of this.db.prepare('SELECT session_id, body FROM messages_v2 ORDER BY session_id, position').all()) {
            const sid = String(row.session_id);
            (result[sid] ??= []).push(JSON.parse(String(row.body)));
        }
        this.remember(result);
        return result;
    }
    private remember(messages: Record<string, NormalizedMessage[]>): void {
        this.known = new Map(Object.entries(messages).map(([sid, list]) => [sid, { reference: list, length: list.length }]));
    }
    save(metadata: unknown, messages: Record<string, NormalizedMessage[]>): void {
        const insert = this.db.prepare('INSERT INTO messages_v2(session_id,position,id,body,search_text) VALUES(?,?,?,?,?)');
        this.db.exec('BEGIN IMMEDIATE');
        try {
            for (const sid of this.known.keys())
                if (!(sid in messages))
                    this.db.prepare('DELETE FROM messages_v2 WHERE session_id=?').run(sid);
            for (const [sid, list] of Object.entries(messages)) {
                const old = this.known.get(sid);
                if (old?.reference === list && old.length === list.length)
                    continue;
                let start = 0;
                if (old?.reference === list && old.length < list.length)
                    start = old.length;
                else
                    this.db.prepare('DELETE FROM messages_v2 WHERE session_id=?').run(sid);
                for (let i = start; i < list.length; i++) {
                    const msg = list[i];
                    const text = (msg.role === 'user' || msg.role === 'assistant') ? msg.blocks.filter(b => b.type === 'text').map(b => b.type === 'text' ? b.text : '').join(' ').replace(/\s+/g, ' ').trim() : '';
                    insert.run(sid, i, msg.id, JSON.stringify(msg), text.toLowerCase());
                }
            }
            this.db.prepare('INSERT INTO kv_store(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').run('app_state_v2', JSON.stringify(metadata), Date.now());
            this.db.exec('COMMIT');
            this.remember(messages);
        }
        catch (error) {
            this.db.exec('ROLLBACK');
            throw error;
        }
    }
    search(query: string, limit: number): { sessionId:string;position:number }[] {
        // Parameterized LIKE preserves substring behavior for CJK and two-character queries.
        const escaped = query.replace(/[\\%_]/g, '\\$&');
        const condition = this.fts && [...query].length >= 3 ? 'm.rowid IN (SELECT rowid FROM messages_fts WHERE messages_fts MATCH ?) AND ' : '';
        const params: unknown[] = condition ? [`"${query.replace(/"/g, '""')}"`] : [];
        return this.db.prepare(`SELECT m.session_id,m.position FROM messages_v2 m JOIN json_each((SELECT value FROM kv_store WHERE key='app_state_v2'),'$.sessions') s ON json_extract(s.value,'$.id')=m.session_id WHERE ${condition}m.search_text LIKE ? ESCAPE '\\' ORDER BY json_extract(s.value,'$.updatedAt') DESC,m.position DESC LIMIT ?`).all(...params, `%${escaped}%`, limit).map(row => ({sessionId:String(row.session_id),position:Number(row.position)}));
    }
}
