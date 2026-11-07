/** Placeholder blocks while a runs page loads (no layout jump: same grid as the page). */
export default function RunsSkeleton({ variant }: { variant: "grid" | "detail" }) {
  const block = "animate-pulse rounded-2xl bg-border/60 motion-reduce:animate-none";
  return (
    <div role="status" aria-label="Loading">
      <div className={`${block} mb-2 h-4 w-32`} />
      <div className={`${block} mb-6 h-9 w-56`} />
      {variant === "grid" ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className={`${block} h-32`} />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:gap-6">
          <div className={`${block} h-72`} />
          <div className="space-y-3">
            <div className={`${block} h-28`} />
            <div className={`${block} h-28`} />
          </div>
        </div>
      )}
    </div>
  );
}
