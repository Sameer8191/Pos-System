import Link from "next/link";

export default function Home() {
  return (
    <main className="launch-page">
      <video
        className="launch-video"
        autoPlay
        muted
        loop
        playsInline
        preload="metadata"
        aria-hidden="true"
      >
        <source src="/214500.mp4" type="video/mp4" />
      </video>
      <div className="launch-shade" aria-hidden="true" />

      <header className="site-header">
        <Link className="brand" href="/" aria-label="POS System home">
          <span className="brand-mark" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <span>
            POS<span className="brand-light">SYSTEM</span>
          </span>
        </Link>
        <span className="header-note">
          <span className="status-dot" /> IN DEVELOPMENT
        </span>
      </header>

      <section className="hero" aria-labelledby="hero-title">
        <p className="eyebrow">
          <span /> A quick update
        </p>
        <h1 id="hero-title">
          I’m building
          <br />
          the <span>foundation</span> first.
        </h1>
        <p className="hero-copy">
          The product page isn’t ready yet. I’m focused on getting the core
          systems right before opening it up.
        </p>
        <div className="hero-actions">
          <span className="build-status">
            <span className="status-dot" /> Still in the workshop
          </span>
          <a className="health-link" href="/api/health">
            <span>Check API status</span>
            <span className="arrow" aria-hidden="true">
              ↗
            </span>
          </a>
        </div>
      </section>

      <footer className="site-footer">
        <span>Thanks for stopping by. More soon.</span>
        <a
          className="github-link"
          href="https://github.com/Sameer8191/Pos-System"
          target="_blank"
          rel="noopener noreferrer"
        >
          <span>Find me on GitHub</span>
          <span className="arrow" aria-hidden="true">
            ↗
          </span>
        </a>
      </footer>
      <span className="side-note" aria-hidden="true">
        MADE FOR WHAT’S NEXT
      </span>
    </main>
  );
}
