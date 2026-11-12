import { storeApp } from './app.mjs';
import { connect } from './db.mjs';
import { hmlab } from './hmlab.mjs';

const db = connect();
const server = storeApp({ db, provider:hmlab(process.env) }).listen(
  Number(process.env.PORT || 4173), process.env.BIND || '127.0.0.1',
  error => {
    if (error) {
      console.error('Store could not listen', error.code || error.name);
      process.exitCode = 1;
      void db.end();
      return;
    }
    console.log('OdooTec Store listening on port ' + server.address().port);
  });
process.on('SIGTERM', () => server.close(() => void db.end()));
