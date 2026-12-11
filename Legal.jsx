import { CSS, SiteNav, SiteFooter } from './site.jsx'

// Shared layout for the privacy and terms pages, in the same style as the rest of the site
const LCSS = `
.lg-head{padding:168px 0 56px;border-bottom:1px solid var(--line)}
.lg-body{max-width:760px;padding:64px 0 120px}
.lg-body h2{font-size:22px;font-weight:500;letter-spacing:-.02em;margin:48px 0 14px}
.lg-body h2:first-child{margin-top:0}
.lg-body p,.lg-body li{font-size:16px;line-height:1.7;color:var(--mut)}
.lg-body p{margin:0 0 14px}
.lg-body ul{margin:0 0 14px;padding-left:20px}
.lg-body li{margin:6px 0}
.lg-body strong{color:var(--fg);font-weight:500}
.lg-body a{color:var(--fg);border-bottom:1px solid var(--line2)}
@media (max-width:720px){.lg-head{padding:128px 0 40px}.lg-body{padding:44px 0 88px}}
`

export default function Legal({ title, updated, children }) {
  return (
    <div className="ox">
      <style>{CSS + LCSS}</style>
      <SiteNav />
      <header className="lg-head">
        <div className="ox-wrap">
          <h1 className="ox-h2" style={{ fontSize: 'clamp(40px,5.6vw,84px)' }}>{title}</h1>
          <div className="ox-mono ox-dim" style={{ marginTop: 24 }}>Last updated {updated}</div>
        </div>
      </header>
      <main className="ox-wrap"><div className="lg-body">{children}</div></main>
      <SiteFooter />
    </div>
  )
}
