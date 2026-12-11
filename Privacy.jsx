import Legal from './Legal.jsx'

export default function Privacy() {
  return (
    <Legal title="Privacy" updated="December 2026">
      <h2>Who we are</h2>
      <p>OrbitOS runs the satellite tracking service at this website. If you have any question about your data, email <a href="mailto:hello@orbitos.space">hello@orbitos.space</a>.</p>

      <h2>What we collect</h2>
      <ul>
        <li><strong>Your account:</strong> your email address. Your password is handled by our sign-in provider, Supabase; we never see it.</li>
        <li><strong>Your watchlist:</strong> the satellites you choose to watch and the alert distance you pick for each.</li>
        <li><strong>Alerts:</strong> a record of which close approaches we've already emailed you about, so you don't get the same alert twice.</li>
        <li><strong>Billing, if you subscribe:</strong> your plan, its status and your Stripe customer ID. Card details go straight to Stripe; we never see or store them.</li>
        <li><strong>Technical data:</strong> our hosting provider processes standard request data, such as IP addresses, to serve the site and protect it from abuse.</li>
      </ul>
      <p>We don't collect your location, data about your own spacecraft operations, or anything for advertising.</p>

      <h2>How we use it</h2>
      <ul>
        <li>To run your account and show you conjunctions</li>
        <li>To email you alerts for satellites you watch, plus essential account and billing emails</li>
        <li>To take payments, if you subscribe</li>
        <li>To keep the service secure</li>
      </ul>
      <p>We don't sell your data or use it for advertising.</p>

      <h2>Cookies and browser storage</h2>
      <p>We don't use advertising or analytics cookies. Your browser stores your sign-in session and a copy of the satellite data so the tracker loads quickly. Both are needed for the site to work, which is why there's no cookie banner.</p>

      <h2>Services that handle data for us</h2>
      <ul>
        <li><strong>Supabase:</strong> accounts and database</li>
        <li><strong>Cloudflare:</strong> website hosting</li>
        <li><strong>Stripe:</strong> payments</li>
        <li><strong>Resend:</strong> sending emails</li>
        <li><strong>GitHub:</strong> runs the scheduled job that screens satellites and sends alerts</li>
      </ul>
      <p>Satellite data comes from CelesTrak. No personal data is sent to them.</p>

      <h2>How long we keep it</h2>
      <p>We keep your data while you have an account. Ask us to delete your account and we'll remove your account, watchlist and alert records. Stripe keeps payment records for as long as the law requires.</p>

      <h2>Your rights</h2>
      <p>Under UK data protection law you can ask to see, correct, export or delete your data, or object to how we use it. Email <a href="mailto:hello@orbitos.space">hello@orbitos.space</a>. If you're unhappy with how we've handled your data, you can complain to the Information Commissioner's Office at <a href="https://ico.org.uk" target="_blank" rel="noopener">ico.org.uk</a>.</p>

      <h2>Changes</h2>
      <p>If we change this policy, we'll update the date at the top and, for significant changes, email account holders.</p>
    </Legal>
  )
}
