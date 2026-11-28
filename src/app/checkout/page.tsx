import type { CheckoutItemInput, OrderSource } from "@/types/order";
import CheckoutPage from "@/components/checkout/CheckoutPage";

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function getStr(v: string | string[] | undefined): string {
  if (!v) return "";
  return Array.isArray(v) ? (v[0] ?? "") : v;
}

export default async function CheckoutRoute({ searchParams }: Props) {
  const params = await searchParams;
  const source = (getStr(params["source"]) || "cart") as OrderSource;

  let directItems: CheckoutItemInput[] | undefined;

  if (source === "direct") {
    // source=direct: productId, productName, price, options, quantity from URL
    const productId = getStr(params["productId"]);
    const productName = decodeURIComponent(getStr(params["productName"]));
    const price = Number(getStr(params["price"])) || 0;
    const quantity = Number(getStr(params["quantity"])) || 1;
    let selectedOptions: Record<string, string> = {};
    try {
      selectedOptions = JSON.parse(
        decodeURIComponent(getStr(params["options"]) || "{}")
      ) as Record<string, string>;
    } catch {
      selectedOptions = {};
    }

    if (productId) {
      directItems = [
        { productId, productName, productPrice: price, selectedOptions, quantity },
      ];
    }
  }

  return <CheckoutPage source={source} directItems={directItems} />;
}
