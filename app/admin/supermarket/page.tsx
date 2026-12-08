// Legacy route: the store registry now lives at /admin/store.
import { redirect } from "next/navigation";

export default function LegacySupermarketPage() {
  redirect("/admin/store");
}
