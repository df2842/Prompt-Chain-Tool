/** Placeholder while a chain page loads: a header and a few step-sized blocks. */
export default function ChainLoading() {
  const block = "animate-pulse rounded-2xl bg-border/60 motion-reduce:animate-none";
  return (
    <div role="status" aria-label="Loading" className="mx-auto max-w-4xl">
      <div className={`${block} mb-3 h-6 w-28`} />
      <div className={`${block} mb-2 h-9 w-64 max-w-full`} />
      <div className={`${block} mb-5 h-4 w-48 max-w-full`} />
      <div className={`${block} mb-8 h-10 w-80 max-w-full`} />
      <div className="space-y-3">
        <div className={`${block} h-36`} />
        <div className={`${block} h-36`} />
      </div>
    </div>
  );
}
