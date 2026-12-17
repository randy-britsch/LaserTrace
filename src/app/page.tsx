import Image from 'next/image';
import Link from 'next/link';

const examples = [
  { src: '/samples/wildflower.png', label: 'Wildflower' },
  { src: '/samples/mountain-badge.png', label: 'Mountain badge' },
  { src: '/samples/sailboat.png', label: 'Sailboat' },
];

export default function Home() {
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-50 border-b border-border-subtle bg-surface/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4">
          <Link href="/" className="flex items-center gap-3 rounded-lg" aria-label="LaserTrace home">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent-soft text-accent">
              <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v5m0 0c-3 2-5 4-7 8m7-8c3 2 5 4 7 8M5 16c2 2 4.5 4 7 4s5-2 7-4M3 22h18" />
              </svg>
            </span>
            <span>
              <span className="block text-lg font-extrabold tracking-tight text-foreground" style={{ fontFamily: 'var(--font-display)' }}>LaserTrace</span>
              <span className="block text-[10px] uppercase tracking-[0.12em] text-text-muted">Tools for makers</span>
            </span>
          </Link>
          <nav aria-label="Main navigation" className="hidden items-center gap-7 md:flex">
            <a href="#examples" className="text-sm font-medium text-text-secondary transition-colors hover:text-accent">Examples</a>
            <a href="#how-it-works" className="text-sm font-medium text-text-secondary transition-colors hover:text-accent">How it works</a>
            <Link href="/studio#upload" className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-hover">Start a design</Link>
          </nav>
          <Link href="/studio#upload" className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-hover md:hidden">Get started</Link>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">
        <div className="landing-page">
          <section className="landing-hero" aria-labelledby="landing-title">
            <div className="landing-copy">
              <span className="landing-eyebrow"><span className="landing-eyebrow-dot" /> A creative workspace for makers</span>
              <h1 id="landing-title">Your artwork,<br /><em>ready to make.</em></h1>
              <p className="landing-lede">Turn an image into a clean laser engraving design or an embroidery file. Explore the preview, refine the details, and shape your idea into something you can make.</p>
              <div className="landing-proof" aria-label="Key benefits">
                <span><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 10 3 3 7-7" /></svg>Preview before export</span>
                <span><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 10 3 3 7-7" /></svg>Laser + embroidery</span>
              </div>
            </div>

            <div id="upload" className="landing-upload-card">
              <div className="landing-card-heading">
                <div>
                  <span className="landing-step-label">START HERE</span>
                  <h2>Bring your design</h2>
                </div>
                <span className="landing-upload-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none"><path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M5 15v4.5A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V15" /></svg>
                </span>
              </div>
              <div data-testid="drop-zone" className="rounded-2xl border-2 border-dashed border-border-strong bg-background px-5 py-8 text-center">
                <div className="space-y-3">
                  <svg className="mx-auto h-11 w-11 text-accent/70" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5m-13.5-9L12 3m0 0 4.5 4.5M12 3v13.5" />
                  </svg>
                  <p className="text-sm font-bold text-foreground">Start with your own artwork</p>
                  <p className="text-xs leading-relaxed text-text-muted">Open the studio to upload an image or an embroidery file, then preview and refine your design.</p>
                </div>
              </div>
              <Link href="/studio#upload" className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-accent-hover">
                Open the design studio <span aria-hidden="true">→</span>
              </Link>
              <p className="landing-upload-note">PNG, JPG, WebP, BMP, SVG, PES and DST · Images up to 10 MB</p>
              <Link href="/studio" className="landing-text-link">Create embroidery from lettering <span aria-hidden="true">→</span></Link>
            </div>
          </section>

          <section id="examples" className="landing-samples" aria-labelledby="samples-title">
            <div className="landing-section-heading">
              <div>
                <span className="landing-step-label">A LITTLE INSPIRATION</span>
                <h2 id="samples-title">Try a design to get started</h2>
              </div>
              <p>Choose a sample in the studio and jump straight into the workspace.</p>
            </div>
            <div className="landing-sample-grid">
              {examples.map((example, index) => (
                <Link key={example.label} href="/studio#examples" className="landing-sample-card">
                  <span className={`landing-sample-art landing-sample-art-${index + 1}`}>
                    <Image src={example.src} alt="" width={500} height={500} className="h-full w-full object-contain" />
                  </span>
                  <span className="landing-sample-caption"><span>{example.label}</span><span aria-hidden="true">↗</span></span>
                </Link>
              ))}
            </div>
          </section>

          <section id="how-it-works" className="landing-how" aria-labelledby="how-title">
            <div className="landing-section-heading landing-how-heading">
              <div>
                <span className="landing-step-label">FROM IDEA TO MAKING</span>
                <h2 id="how-title">A simple path from image to machine</h2>
              </div>
              <p>Keep the creative part simple. Fine-tune your result when you’re ready.</p>
            </div>
            <div className="landing-steps">
              <article className="landing-step">
                <span className="landing-step-number">01</span>
                <h3>Upload your artwork</h3>
                <p>Start with a logo, illustration, lettering, or an existing embroidery file.</p>
              </article>
              <article className="landing-step">
                <span className="landing-step-number">02</span>
                <h3>Preview and refine</h3>
                <p>See how your design is shaping up, then adjust it for your project.</p>
              </article>
              <article className="landing-step">
                <span className="landing-step-number">03</span>
                <h3>Export for your workflow</h3>
                <p>Take your finished design into your laser or embroidery software.</p>
              </article>
            </div>
            <Link href="/studio#upload" className="landing-bottom-cta">Ready when you are <span aria-hidden="true">↑</span></Link>
          </section>
        </div>
      </main>

      <footer className="mt-12 border-t border-border-subtle">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 py-4 text-xs text-text-muted sm:flex-row">
          <span style={{ fontFamily: 'var(--font-display)' }}>LaserTrace v0.1.0</span>
          <a href="https://github.com/randybritsch/LaserTrace" target="_blank" rel="noopener noreferrer" className="transition-colors hover:text-accent">GitHub</a>
        </div>
      </footer>
    </div>
  );
}
