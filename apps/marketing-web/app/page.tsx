import { pilotPublicContent } from "./pilot-public-content";

export default function PublicPage() {
  return (
    <>
      <a className="skipLink" href="#main-content">
        Skip to main content
      </a>
      <header className="siteHeader">
        <span className="brand">
          <img src="/ordelan-mark.svg" alt="" width="32" height="32" />
          {pilotPublicContent.brand}
        </span>
        <span className="workingBrand">Working brand</span>
      </header>
      <main id="main-content" tabIndex={-1}>
        <section className="hero" aria-labelledby="pilot-heading">
          <div className="heroCopy">
            <p className="eyebrow">{pilotPublicContent.statusLabel}</p>
            <h1 id="pilot-heading">{pilotPublicContent.heading}</h1>
            <p className="lede">{pilotPublicContent.summary}</p>
          </div>
          <img
            className="heroImage"
            src="/repair-illustration.jpg"
            alt=""
            width="768"
            height="512"
          />
        </section>

        <section
          className="statusPanel glass-surface"
          aria-labelledby="status-heading"
        >
          <div>
            <p className="sectionLabel">Current status</p>
            <h2 id="status-heading">Clear information before access</h2>
          </div>
          <dl className="statusList">
            <div>
              <dt>Booking</dt>
              <dd>Not available on this website</dd>
            </div>
            <div>
              <dt>Service areas</dt>
              <dd>Still being validated</dd>
            </div>
            <div>
              <dt>Pilot access</dt>
              <dd>Invitation only after approvals</dd>
            </div>
          </dl>
        </section>

        <section className="explanation" aria-labelledby="next-heading">
          <p className="sectionLabel">Before invitations</p>
          <h2 id="next-heading">What will be published here</h2>
          <p>{pilotPublicContent.nextUpdate}</p>
          <p className="privacyNote">{pilotPublicContent.privacyNote}</p>
        </section>
      </main>
      <footer>
        <p>
          {pilotPublicContent.brand} is a working brand pending the required
          clearance.
        </p>
      </footer>
    </>
  );
}
