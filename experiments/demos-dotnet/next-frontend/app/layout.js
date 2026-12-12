import './style.css'

export const metadata = { title: 'OdooTec Demos' }

export default function Layout({ children }) {
  return <html lang="en"><body>
    <header><strong>OdooTec <span>Demos</span></strong><small>Isolated pilot</small></header>
    <main>{children}</main>
  </body></html>
}
