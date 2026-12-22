"use client"

/* Last-resort boundary for errors thrown above app/error.tsx (root layout, providers).
   Self-contained: no theme tokens, no providers, no CSS imports. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          background: "#0b0b0c",
          color: "#e7e7e8",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <div style={{ textAlign: "center", maxWidth: 320, padding: 24 }}>
          <h2 style={{ fontSize: 16, fontWeight: 500, margin: "0 0 8px" }}>Dashboard interrupted</h2>
          <p style={{ fontSize: 12, lineHeight: 1.6, opacity: 0.65, margin: "0 0 16px" }}>
            Something went wrong while rendering. Reload to reconnect.
          </p>
          <button
            type="button"
            onClick={() => {
              reset()
              window.location.reload()
            }}
            style={{
              height: 36,
              padding: "0 16px",
              borderRadius: 8,
              border: 0,
              background: "#e7e7e8",
              color: "#0b0b0c",
              fontSize: 12,
              fontWeight: 500,
              cursor: "pointer",
            }}
          >
            Reload page
          </button>
        </div>
      </body>
    </html>
  )
}
