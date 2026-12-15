import Link from "next/link";

export default function NotFound() {
  return (
    <div className="center-page">
      <div className="card panel">
        <h1>Board not found</h1>
        <p className="muted">It may have been deleted, or the link is mistyped.</p>
        <Link className="btn pri" href="/boards">
          Your boards
        </Link>
      </div>
    </div>
  );
}
