import {DatabaseSync} from 'node:sqlite';
export class LocalD1 {
 constructor(path=':memory:'){this.sql=new DatabaseSync(path);}
 async exec(sql){this.sql.exec(sql);return {count:1,duration:0};}
 prepare(sql){const db=this;return {sql,args:[],bind(...args){return {...this,args};},execute(){const stmt=db.sql.prepare(this.sql);if(stmt.columns().length)return {results:stmt.all(...this.args).map(r=>({...r})),meta:{changes:db.sql.prepare('SELECT changes() AS n').get().n}};const x=stmt.run(...this.args);return {results:[],meta:{changes:Number(x.changes)}};},async all(){return this.execute();},async first(){return this.execute().results[0]??null;},async run(){return this.execute();}};}
 async batch(stmts){this.sql.exec('BEGIN');try{const out=stmts.map(s=>s.execute());this.sql.exec('COMMIT');return out;}catch(e){this.sql.exec('ROLLBACK');throw e;}}
}
