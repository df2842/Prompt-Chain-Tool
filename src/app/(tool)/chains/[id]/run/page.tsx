import { notFound } from "next/navigation";
import SetupNotice from "@/components/SetupNotice";
import RunChain from "@/components/runs/RunChain";
import { ChainHeader } from "@/components/runs/ui";
import { requireAdmin } from "@/lib/admin";
import { loadPhoto, loadPhotoPage, loadRunChain, param, parseId, SchemaMissingError, type RunChainInfo } from "@/lib/runs";

export const dynamic = "force-dynamic";
export const metadata = { title: "Run chain" };

/** Generate: run this chain on a new or existing photo and watch each step. ?image=<id> preselects a photo. */
export default async function RunPage({ params, searchParams }: PageProps<"/chains/[id]/run">) {
  const { supabase } = await requireAdmin();
  const id = parseId((await params).id);
  if (!id) notFound();

  let chain: RunChainInfo | null = null;
  try {
    chain = await loadRunChain(supabase, id);
  } catch (err) {
    if (!(err instanceof SchemaMissingError)) throw err;
    return <SetupNotice what="The prompt chain tables" />;
  }
  if (!chain) notFound();

  const imageId = param(await searchParams, "image", 36);
  const [photos, preset] = await Promise.all([
    loadPhotoPage(supabase, 1).catch(() => null),
    imageId ? loadPhoto(supabase, imageId) : null,
  ]);

  return (
    <div>
      <ChainHeader chainId={chain.id} chainName={chain.name} title="Run chain" current="run" />
      <RunChain chainId={chain.id} steps={chain.steps} photos={photos} preset={preset} />
    </div>
  );
}
