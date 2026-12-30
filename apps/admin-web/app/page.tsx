export const metadata = { title: "Access required" };

export default function AdminPage() {
  return (
    <main className="glass-surface">
      <span className="accessIcon" aria-hidden="true">
        <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
          <rect
            x="7"
            y="14"
            width="18"
            height="14"
            rx="3"
            stroke="currentColor"
            strokeWidth="2.5"
          />
          <path
            d="M11 14v-4a5 5 0 0 1 10 0v4m-5 6v3"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>
      </span>
      <h1>{metadata.title}</h1>
      <p>The administration workspace is unavailable in this local build.</p>
    </main>
  );
}
