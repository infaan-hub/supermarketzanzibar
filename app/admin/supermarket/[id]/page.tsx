// Legacy route: store detail now lives at /admin/store/<id>.
import { redirect } from "next/navigation";

export default async function LegacySupermarketDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/admin/store/${id}`);
}
