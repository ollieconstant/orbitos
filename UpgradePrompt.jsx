import { C } from './theme.js'

// Small upsell at the bottom of the sidebar for free users
export default function UpgradePrompt() {
  return (
    <div style={{ padding: '12px 16px 16px', borderTop: `1px solid ${C.line}`, flexShrink: 0 }}>
      <div style={{ fontSize: 14, fontWeight: 500, color: C.fg, marginBottom: 4 }}>Watch up to 25 satellites</div>
      <div style={{ fontSize: 12.5, color: C.mut, marginBottom: 12, lineHeight: 1.5 }}>Pro raises the watch limit from 3 to 25, with email alerts for each. 14-day free trial.</div>
      <a href="/pricing" className="oa-btn sec" style={{ width: '100%', justifyContent: 'center' }}>See Pro →</a>
    </div>
  )
}
