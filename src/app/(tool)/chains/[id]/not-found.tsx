import Link from "next/link";
import EmptyState from "@/components/charts/EmptyState";

/** Unknown or deleted chain id (also used by the chain's run and media pages). */
export default function ChainNotFound() {
  return (
    <div className="mx-auto max-w-4xl">
      <EmptyState icon="🔍" title="Prompt chain not found">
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
