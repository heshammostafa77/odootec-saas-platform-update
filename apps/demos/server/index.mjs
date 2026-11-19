import { demosApp } from './app.mjs';
import { connect } from './db.mjs';
import { engine } from './engine.mjs';

const db = connect();
const bind = process.env.BIND || '127.0.0.1';
const server = demosApp({ db, engine:engine(process.env) }).listen(Number(process.env.PORT || 4174), bind, error => {
  if (error) {
    console.error('Demos portal could not listen', error.code || error.name);
    process.exitCode = 1;
    void db.end();
    return;
  }
  console.log('OdooTec Demos portal listening on port ' + server.address().port);
});
process.on('SIGTERM', () => server.close(() => void db.end()));
