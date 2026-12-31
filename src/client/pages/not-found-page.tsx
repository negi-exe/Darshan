import { Link } from "react-router";

export function NotFoundPage() {
  return (
    <>
      <title>Page not found | Darshan</title>
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="mt-2 max-w-prose">
        Nothing is at this address. Go to{" "}
        <Link to="/" className="text-accent underline">
          the map
        </Link>
        .
      </p>
    </>
  );
}
