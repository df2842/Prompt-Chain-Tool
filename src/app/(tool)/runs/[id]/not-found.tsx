import Link from "next/link";
import EmptyState from "@/components/charts/EmptyState";

/** Unknown, malformed or hidden run id. */
export default function RunNotFound() {
  return (
    <div className="mx-auto max-w-4xl">
      <EmptyState icon="🔍" title="Run not found">
        It may have been deleted.
      </EmptyState>
      <div className="mt-4 flex justify-center">
        <Link href="/" className="btn btn-primary">
          <span aria-hidden>←</span> All chains
        </Link>
      </div>
    </div>
  );
}
