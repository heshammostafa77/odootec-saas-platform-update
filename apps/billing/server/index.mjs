import { billingApp } from './app.mjs';
import { connect } from './db.mjs';

const db = connect();
const bind = process.env.BIND || '127.0.0.1';
const server = billingApp({ db }).listen(Number(process.env.PORT || 4180), bind, error => {
  if (error) {
    console.error('Billing could not listen', error.code || error.name);
    process.exitCode = 1;
    void db.end();
    return;
  }
  console.log('OdooTec Billing internal API listening on port ' + server.address().port);
});
process.on('SIGTERM', () => server.close(() => void db.end()));
