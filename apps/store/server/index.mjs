import { storeApp, storeInternalApp } from './app.mjs';
import { connect } from './db.mjs';
import { hmlab } from './hmlab.mjs';

const db = connect();
const bind = process.env.BIND || '127.0.0.1';
const servers = [];
function listen(app, port, label) {
  const server = app.listen(port, bind, error => {
    if (error) {
      console.error('Store could not listen', error.code || error.name);
      process.exitCode = 1;
      for (const other of servers) other.close();
      void db.end();
      return;
    }
    console.log('OdooTec ' + label + ' listening on port ' + server.address().port);
  });
  servers.push(server);
}

listen(storeApp({ db, provider:hmlab(process.env) }), Number(process.env.PORT || 4173), 'Store');
// Cluster-internal API for HMLAB. Its Service port is never attached to a Gateway route.
if (process.env.STORE_INTERNAL_PORT) listen(storeInternalApp({ db }), Number(process.env.STORE_INTERNAL_PORT), 'Store internal API');

process.on('SIGTERM', () => {
  let open = servers.length;
  for (const server of servers) server.close(() => { if (--open === 0) void db.end(); });
});
