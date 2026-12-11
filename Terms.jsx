import Legal from './Legal.jsx'

export default function Terms() {
  return (
    <Legal title="Terms" updated="December 2026">
      <h2>What OrbitOS is</h2>
      <p>OrbitOS shows satellite positions and predicts close approaches using public orbital data from CelesTrak and the SGP4 model. <strong>It's a decision-support tool.</strong> Predictions can be wrong, especially for satellites that have recently manoeuvred. Don't use OrbitOS as the only basis for spacecraft manoeuvre or safety decisions.</p>

      <h2>Your account</h2>
      <ul>
        <li>Use a real email address and keep your password secure.</li>
        <li>Each account is for one person.</li>
        <li>You must be 18 or over to subscribe to a paid plan.</li>
      </ul>

      <h2>Fair use</h2>
      <p>Use OrbitOS for lawful purposes. Please don't:</p>
      <ul>
        <li>try to get around limits or access controls, or access other people's data</li>
        <li>scrape the site or API in bulk</li>
        <li>use OrbitOS in breach of UK law or export-control rules</li>
      </ul>

      <h2>Plans and billing</h2>
      <ul>
        <li><strong>Free:</strong> as described on the pricing page. We may change what it includes.</li>
        <li><strong>Pro:</strong> billed monthly or yearly through Stripe. Your first subscription starts with a 14-day free trial; you're charged when it ends unless you cancel first.</li>
        <li><strong>Cancelling:</strong> cancel any time from the billing portal (Pro · Manage in the tracker). You keep Pro until the end of the period you've paid for. We don't refund part-periods.</li>
        <li><strong>Price changes:</strong> we'll give at least 30 days' notice before changing what existing subscribers pay.</li>
      </ul>
      <p>None of this affects your statutory rights as a consumer.</p>

      <h2>Availability</h2>
      <p>We work to keep OrbitOS running and up to date, but we don't guarantee it will always be available, and we may change or remove features.</p>

      <h2>Liability</h2>
      <p>OrbitOS is provided as it is. As far as the law allows, we aren't liable for losses arising from decisions made using it. Nothing in these terms limits liability that can't be limited by law.</p>

      <h2>Law</h2>
      <p>These terms are governed by the law of England and Wales.</p>

      <h2>Contact</h2>
      <p>Questions about these terms: <a href="mailto:hello@orbitos.space">hello@orbitos.space</a>.</p>
    </Legal>
  )
}
