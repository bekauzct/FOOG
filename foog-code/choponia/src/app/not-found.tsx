import './globals.css';

export default function GlobalNotFound() {
  return (
    <html lang="uz">
      <body>
        <div className="auth-wrap">
          <div className="auth-card" style={{ textAlign: 'center', justifyItems: 'center' }}>
            <span className="mono" style={{ fontSize: 64, fontWeight: 600, color: 'var(--g)' }}>404</span>
            <h1 style={{ fontSize: 28 }}>Sahifa topilmadi</h1>
            <a className="btn btn-g" href={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/uz`}>Bosh sahifa</a>
          </div>
        </div>
      </body>
    </html>
  );
}
