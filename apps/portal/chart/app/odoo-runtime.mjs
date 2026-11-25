// What differs between Odoo release images at runtime. Odoo 18-20 images run Python 3 as odoo
// (100:101). The Odoo 10 image (images/odoo-enterprise/odoo10, OdooTec projects only) runs
// Python 2.7 as odoo (105:109) and has Odoo 10's command line (no --http-interface, --no-http,
// --test-tags or --with-demo), so it gets Python 2 build and import runners of its own.
const current = Object.freeze({
  legacy: false, python: 'python3', buildRunner: 'runner.py', importRunner: 'import.py',
  uid: 100, gid: 101, noHttp: '--no-http', httpInterface: '--http-interface'
});
const odoo10 = Object.freeze({
  legacy: true, python: 'python', buildRunner: 'runner10.py', importRunner: 'import10.py',
  uid: 105, gid: 109, noHttp: '--no-xmlrpc', httpInterface: '--xmlrpc-interface'
});

export function odooRuntime(version = '20.0') {
  return String(version) === '10.0' ? odoo10 : current;
}
