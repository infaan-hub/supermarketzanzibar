import { StockPageContent } from "@/app/stock/page";

// Manager stock view: inventory levels only. The camera count/register,
// Stock IN/OUT scan, and adjustments/write-offs tools stay on the canonical
// `/stock` page for roles that need them.
export default function ManagerStockPage() {
  return <StockPageContent showInventoryTools={false} />;
}
